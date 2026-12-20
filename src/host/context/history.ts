import type { MessageRecord } from '../../shared/types.ts'
import { redactSecrets } from '../memory/extraction.ts'
import type { CeteStore } from '../store.ts'
import { excerpt } from '../text.ts'
import { fitExcerpts } from './budget.ts'
import type { ConversationMaintenance } from './maintenance.ts'

// Share space left by short answers. The target is soft for very large
// backlogs: a saved checkpoint must see every message it claims to cover.
export function historyTranscript(messages: readonly MessageRecord[], budget: number): string {
  const lines = messages.map(m => {
    const who = m.dmFromBotName ? `同事私信 ${m.dmFromBotName}` : m.role === 'user' ? '用户' : m.senderName || '助手'
    const steps = m.steps?.length ? `（执行了 ${m.steps.length} 步工具）` : ''
    return redactSecrets(`#${m.seq} [${who}]${steps}: ${m.text}`).replace(/\s+/g, ' ').trim()
  })
  return fitExcerpts(lines, budget - lines.length, 'chars').join('\n')
}

interface TurnHistory {
  userMessage: MessageRecord
  replies: MessageRecord[]
  resumeHistory?: MessageRecord[]
  attemptedCompaction?: boolean
}

export async function prepareHistory(
  store: CeteStore, maintenance: ConversationMaintenance,
  targetId: string, run: TurnHistory, limit: number, signal: AbortSignal,
) {
  const { userMessage, replies, resumeHistory } = run
  // Use the same cutoff for the raw window and the checkpoint. Background
  // deliveries and sibling replies may already have been appended to disk.
  const beforeSeq = userMessage.seq + 1
  function snapshot() {
    if (resumeHistory) return { compaction: null, messages: resumeHistory }
    const saved = store.getCompaction(targetId)
    const compaction = saved && saved.upToSeq < userMessage.seq ? saved : null
    const messages = store.readAllMessages(targetId).filter(m =>
      m.seq < beforeSeq && m.seq > (compaction?.upToSeq ?? 0))
    return { compaction, messages }
  }
  let history = snapshot()
  if (!resumeHistory && !run.attemptedCompaction && history.messages.length > limit) {
    run.attemptedCompaction = true
    try {
      await maintenance.compactHistory(targetId, {
        beforeSeq, keepRecent: Math.floor(limit * 0.75), signal,
      })
    } catch {
      // A failed summarizer must not block the actual reply or overwrite history.
      signal.throwIfAborted()
    }
    history = snapshot()
  }

  const all = [...history.messages, ...replies]
  const messages = all.slice(-limit)
  const overflow = all.slice(0, -limit)
  // Even a long roundtable must keep the original request and its attachments.
  const current = overflow.findIndex(m => m.id === userMessage.id)
  if (current >= 0) {
    overflow.push(messages.shift()!)
    messages.unshift(...overflow.splice(current, 1))
  }
  return {
    messages, compaction: history.compaction,
    earlier: overflow.length ? excerpt(historyTranscript(overflow, 4_000), 4_000) : '',
  }
}
