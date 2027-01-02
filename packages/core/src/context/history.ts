import { historyTarget } from '@cete/contracts/sessions/catalog.ts'
import type { MessageRecord, PublicAttachment } from '@cete/contracts/types.ts'
import { redactSecrets } from '@cete/contracts/secret-patterns.ts'
import type { CeteStore } from '../store.ts'
import { excerpt } from '../text.ts'
import { fitExcerpts } from './budget.ts'
import type { ConversationMaintenance } from './maintenance.ts'

const MIN_LINE_CHARS = 80
const MAX_ATTACHMENT_BYTES = 4 * 1024 * 1024

// Redact complete files before taking either edge. Keep binary data, local
// paths and files beyond the read budget out of background requests.
function attachmentReader(store: CeteStore) {
  let bytesLeft = MAX_ATTACHMENT_BYTES
  const cache = new Map<string, string>()
  return (att: PublicAttachment) => {
    const cached = cache.get(att.id)
    if (cached !== undefined) return cached
    const label = redactSecrets(`[Attachment ${att.fileName} (${att.mime})]`)
    let line = label
    if (att.isText && att.size <= bytesLeft) {
      bytesLeft -= att.size
      try {
        const { buffer } = store.readAttachmentBytes(att.id)
        const text = redactSecrets(buffer.toString('utf8')).replace(/\s+/g, ' ').trim()
        line += ' ' + excerpt(text, 2_000)
      } catch {
        line += ' (unreadable)'
      }
    } else if (att.isText) {
      line += ' (content omitted)'
    }
    cache.set(att.id, line)
    return line
  }
}

function historyTranscript(
  messages: readonly MessageRecord[], budget: number, readAttachment: ReturnType<typeof attachmentReader>,
  mode: 'checkpoint' | 'fallback',
) {
  const lines: string[] = []
  let remaining = budget
  let count = 0
  for (const m of messages) {
    const who = m.dmFromBotName ? `Private message from ${m.dmFromBotName}` : m.role === 'user' ? 'User' : m.senderName || 'Assistant'
    const steps = m.steps?.length ? ` (${m.steps.length} tool calls)` : ''
    const line = redactSecrets(`#${m.seq} [${who}]${steps}: ${m.text}`).replace(/\s+/g, ' ').trim()
    const attachments = m.attachments ?? []
    // Reserve each line's minimum before sharing spare space. Only checkpoint
    // a contiguous prefix, and never read files belonging to a later batch.
    const reserve = Math.min(line.length, MIN_LINE_CHARS) + 1 + attachments.length * (MIN_LINE_CHARS + 1)
    if (mode === 'checkpoint' && count > 0 && reserve > remaining) break
    remaining -= reserve
    lines.push(line, ...attachments.map(readAttachment))
    count++
  }
  // Temporary excerpts may skip the middle of a backlog. An oversized single
  // message with many attachments also has to fit within the hard limit.
  const space = remaining < 0 ? MIN_LINE_CHARS * lines.length : budget - lines.length + 1
  const transcript = excerpt(fitExcerpts(lines, space, 'chars').join('\n'), budget)
  return { transcript, count }
}

// A permanent summary cannot re-check a withdrawn conclusion. Keep its place in
// the transcript without turning the assistant's answer into a new source.
export function withoutSharedResult(m: MessageRecord): MessageRecord {
  if ((!m.sharedDecisionRefs?.length && !m.reviewTaskId) || m.role !== 'bot') return m
  const { id, seq, role, senderName, senderId, timestampMs, status } = m
  return { id, seq, role, senderName, senderId, timestampMs, status, text: '(This past reply relied on a shared conclusion. Go by the material available now.)' }
}

export function checkpointTranscript(store: CeteStore, messages: readonly MessageRecord[], budget: number) {
  if (budget < MIN_LINE_CHARS) return { transcript: '', count: 0 }
  return historyTranscript(messages.map(withoutSharedResult), budget, attachmentReader(store), 'checkpoint')
}

interface TurnHistory {
  userMessage: MessageRecord
  resumeHistory?: MessageRecord[]
  /** One attempt per run. Members who answer at the same time wait for the same summary. */
  compaction?: Promise<unknown>
  readHistoryAttachment?: ReturnType<typeof attachmentReader>
}

export async function prepareHistory(
  store: CeteStore, maintenance: ConversationMaintenance,
  targetId: string, run: TurnHistory, limit: number, signal: AbortSignal,
  replies: readonly MessageRecord[], sessionId?: string,
) {
  const { userMessage, resumeHistory } = run
  const ref = historyTarget(targetId, sessionId)
  // Use the same cutoff for the raw window and the checkpoint. Background
  // deliveries and sibling replies may already have been appended to disk.
  const beforeSeq = userMessage.seq + 1
  function snapshot() {
    if (resumeHistory) return { compaction: null, messages: resumeHistory }
    const saved = store.getCompaction(ref)
    const compaction = saved && saved.upToSeq < userMessage.seq ? saved : null
    const messages = store.historyRange(ref, compaction?.upToSeq ?? 0, beforeSeq)
    return { compaction, messages }
  }
  let history = snapshot()
  if (!resumeHistory && history.messages.length > limit) {
    try {
      run.compaction ??= maintenance.compactHistory(targetId, {
        beforeSeq, sessionId, keepRecent: Math.floor(limit * 0.75), signal,
      })
      await run.compaction
    } catch {
      // A failed summarizer must not block the actual reply or overwrite history.
      signal.throwIfAborted()
    }
    history = snapshot()
  }

  const all = maintenance.forPrompt(targetId, [...history.messages, ...replies])
  const messages = all.slice(-limit)
  const overflow = all.slice(0, -limit)
  // Even a long conversation must keep the original request and its attachments.
  const current = overflow.findIndex(m => m.id === userMessage.id)
  if (current >= 0) {
    overflow.push(messages.shift()!)
    messages.unshift(...overflow.splice(current, 1))
  }
  const earlier = overflow.length
    ? historyTranscript(overflow, 4_000, run.readHistoryAttachment ??= attachmentReader(store), 'fallback').transcript
    : ''
  return {
    messages, compaction: history.compaction,
    earlier,
  }
}
