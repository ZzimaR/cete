import { createHash, randomUUID } from 'node:crypto'
import { branchableMessageIds } from '@cete/contracts/sessions/branch.ts'
import { summarizeUsage } from '@cete/contracts/sessions/telemetry.ts'
import type { CompactionSummary, MessageRecord } from '@cete/contracts/types.ts'
import { quoteFields, quotesOf } from '@cete/contracts/quote.ts'
import { latestReplies } from '@cete/contracts/sessions/reply-group.ts'

/** Flatten markdown into a single readable line for roster subtitles. */
export function markdownPreview(text: string, max = 90): string {
  const out: string[] = []
  let inFence = false
  for (const raw of text.replace(/\r\n/g, '\n').split('\n')) {
    const line = raw.trim()
    if (/^(```|~~~)/.test(line)) {
      if (!inFence) out.push('[代码]')
      inFence = !inFence
      continue
    }
    if (inFence || line === '' || /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?$/.test(line) || /^(-{3,}|\*{3,}|_{3,})$/.test(line)) continue
    let t = line
      .replace(/^#{1,6}\s+/, '')
      .replace(/^>\s?/, '')
      .replace(/^([-*+]|\d+[.)])\s+/, '')
    if (t.startsWith('|')) t = t.replace(/^\||\|$/g, '').split('|').map(c => c.trim()).filter(Boolean).join(' · ')
    t = t
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/(\*\*|__|~~)(.+?)\1/g, '$2')
      .replace(/`+([^`]*)`+/g, '$1')
      .replace(/(^|[^*\w])\*(\S.*?)\*(?!\w)/g, '$1$2')
    if (t) out.push(t)
    if (out.join(' ').length >= max) break
  }
  return out.join(' ').replace(/\s+/g, ' ').trim().slice(0, max)
}

function historyPrefix(messages: MessageRecord[], scope?: string, count = messages.length): string {
  const hash = createHash('sha256')
  // Unscoped histories retain their existing cursor format.
  if (scope) hash.update(scope).update('\0')
  for (let i = 0; i < count; i++) hash.update(messages[i]!.id).update('\0')
  return hash.digest('hex')
}

export interface HistorySummary {
  prefix?: string
  lastId?: string
  revision: string
  count: number
  preview?: string
  replyTimes?: number[]
  atMs?: number
  /** Set when the latest reply failed. A reply the user stopped is not a failure. */
  failure?: string
}

export type MessageInput = Omit<MessageRecord, 'seq' | 'id' | 'timestampMs'> & { id?: string; timestampMs?: number }

export interface HistoryPageOptions {
  includeUsage?: boolean
  prefix?: string
  cursorId?: string
  limit?: number
  afterSeq?: number
  beforeSeq?: number
  maxChars?: number
}

export interface HistoryPage {
  messages: MessageRecord[]
  prefix?: string
  reset: boolean
  hasMore: boolean
  earlierUsage?: ReturnType<typeof summarizeUsage>
}

/** Bound to one session. Message reads return a private snapshot for editing. */
export interface HistoryIO {
  cursorScope?: string
  revision(): string | undefined
  readMessages(): MessageRecord[]
  range?(after: number, before: number): MessageRecord[] | undefined
  around?(id: string, maxBefore: number): MessageRecord[] | undefined
  indexedSummary?(room: boolean): HistorySummary | undefined
  page?(options: HistoryPageOptions): HistoryPage | undefined
  search?(needle: string): MessageRecord[] | undefined
  append?(message: Omit<MessageRecord, 'seq'>): MessageRecord
  appendOnce?(message: Omit<MessageRecord, 'seq'>, requestId?: string): MessageRecord | undefined
  writeMessages(messages: MessageRecord[]): string | undefined
  discardVersions?(messages: MessageRecord[]): void
  readSummary(): HistorySummary | null
  writeSummary(summary: HistorySummary): void
  readCompaction(): CompactionSummary | null
  writeCompaction(record: CompactionSummary): void
  clearCompaction(): void
  error(message: string, code: 'CETE_INVALID_ARGS' | 'CETE_NOT_FOUND'): Error
}

/** Hosts resolve ownership and hold the write lock for each mutation. */
export class SessionHistory {
  private readonly io: HistoryIO
  private cached?: HistorySummary

  constructor(io: HistoryIO) {
    this.io = io
  }

  historyRevision(): string | undefined {
    return this.io.revision()
  }

  readAllMessages(): MessageRecord[] {
    const raw = this.io.readMessages()
    return Array.isArray(raw) ? raw : []
  }

  private writeMessages(messages: MessageRecord[]) {
    const revision = this.io.writeMessages(messages)
    if (revision) this.persistHistorySummary(revision, messages)
  }

  private persistHistorySummary(revision: string, messages: MessageRecord[]): HistorySummary {
    const last = messages.at(-1)
    // Members who answered together finish in any order, so a failure may not be the last line.
    const failed = latestReplies(messages).find(message => message.status === 'error' || message.abortedReason === 'timeout')
    const summary = {
      revision,
      prefix: historyPrefix(messages, this.io.cursorScope),
      lastId: last?.id,
      count: messages.length,
      replyTimes: messages.filter(m => m.role !== 'user' && !m.dmFromBotId && !m.dmFromBotName && m.status === 'done')
        .slice(-100).reverse().map(m => m.timestampMs),
      preview: last ? markdownPreview(last.text) : undefined,
      atMs: last?.timestampMs,
      ...(failed ? { failure: (failed.error || 'error').slice(0, 300) } : {}),
    }
    this.cached = summary
    try { this.io.writeSummary(summary) } catch {
      // The original history is authoritative and remains usable without its index.
    }
    return summary
  }

  historySummary(room = false): HistorySummary {
    const indexed = this.io.indexedSummary?.(room)
    if (indexed) return indexed
    const revision = this.historyRevision()
    if (!revision) return { revision: '', count: 0 }
    const cached = this.cached
    if (cached?.revision === revision && (!room || cached.replyTimes)) return cached
    let disk: HistorySummary | null = null
    try { disk = this.io.readSummary() } catch { /* Rebuild the derived index. */ }
    if (disk?.revision === revision && (!room || Array.isArray(disk.replyTimes)) && disk.prefix && Number.isSafeInteger(disk.count) && disk.count >= 0 &&
        (disk.preview === undefined || typeof disk.preview === 'string') &&
        (disk.atMs === undefined || Number.isFinite(disk.atMs))) {
      this.cached = disk
      return disk
    }
    return this.persistHistorySummary(revision, this.readAllMessages())
  }

  range(after: number, before: number) {
    return this.io.range?.(after, before) ?? this.readAllMessages().filter(m => m.seq > after && m.seq < before)
  }

  getResumeContext(messageId: string) {
    const history = this.readAllMessages()
    const targetIdx = history.findIndex(m => m.id === messageId)
    if (targetIdx < 0) {
      throw this.io.error(`Message "${messageId}" not found for resume.`, 'CETE_NOT_FOUND')
    }
    const failedMsg = history[targetIdx]!
    if (failedMsg.role !== 'bot') {
      throw this.io.error('Can only resume from a bot reply message.', 'CETE_INVALID_ARGS')
    }
    const checkpoint = failedMsg.resumeContext
    const preceding = checkpoint
      ? history.slice(0, targetIdx).filter(message => message.seq < checkpoint.beforeSeq ||
        (message.role === 'bot' && checkpoint.replyIds?.includes(message.id)))
      : history.slice(0, targetIdx).filter(message => !failedMsg.together || message.together?.id !== failedMsg.together.id)
    const prevUser = preceding.findLast(message =>
      message.role === 'user' && (!checkpoint || message.id === checkpoint.userMessageId),
    )
    if (!prevUser) {
      throw this.io.error('No preceding user message found for resume.', 'CETE_INVALID_ARGS')
    }
    return {
      failedMsg,
      prevUser,
      preceding,
      resumeContext: checkpoint ?? { userMessageId: prevUser.id, beforeSeq: failedMsg.seq },
    }
  }

  getMessageCount(): number {
    return this.historySummary().count
  }

  /**
   * Locate a specific messageId anywhere in a conversation's stored history and return
   * a slice ending at that message (up to `maxBefore` preceding messages).
   * Returns `undefined` when the messageId does not exist.
   */
  getMessagesAround(messageId: string, maxBefore = 60): MessageRecord[] | undefined {
    const cleanId = String(messageId ?? '').trim()
    if (!cleanId) return undefined
    const indexed = this.io.around?.(cleanId, Math.max(0, Math.trunc(maxBefore)))
    if (indexed) return indexed.length ? indexed : undefined
    const all = this.readAllMessages()
    const idx = all.findIndex(m => m.id === cleanId)
    if (idx < 0) return undefined
    const start = Math.max(0, idx - Math.max(0, maxBefore))
    return all.slice(start, idx + 1)
  }

  getMessages(options?: HistoryPageOptions): MessageRecord[] {
    return this.getMessagePage(options).messages
  }

  search(needle: string): MessageRecord[] {
    return this.io.search?.(needle) ?? this.readAllMessages().reverse()
  }

  getMessagePage(options?: HistoryPageOptions): HistoryPage {
    const indexed = this.io.page?.(options ?? {})
    if (indexed) return indexed
    if (options?.cursorId && !options.beforeSeq) {
      const summary = this.historySummary()
      if (summary.lastId === options.cursorId && (!options.prefix || options.prefix === summary.prefix)) {
        return { messages: [], hasMore: false, reset: false, prefix: summary.prefix }
      }
    }
    const all = this.readAllMessages()
    const cursorIndex = options?.cursorId ? all.findIndex(m => m.id === options.cursorId) : -1
    const cursor = all[cursorIndex]
    const reset = Boolean(options?.cursorId && (!cursor ||
      (options.prefix && options.prefix !== historyPrefix(all, this.io.cursorScope, cursorIndex + 1))))
    const prefix = historyPrefix(all, this.io.cursorScope)
    const afterSeq = reset ? 0 : cursor && !options?.beforeSeq ? cursor.seq : Number(options?.afterSeq || 0)
    const beforeSeq = reset ? Infinity : options?.beforeSeq || Infinity
    const filtered = afterSeq > 0 || beforeSeq < Infinity
      ? all.filter(m => m.seq > afterSeq && m.seq < beforeSeq)
      : all
    const limit = Math.min(Math.max(Math.trunc(Number(options?.limit || 50)), 1), 200)
    const hasMore = filtered.length > limit
    const sliced = filtered.slice(-limit)
    const maxChars = Number(options?.maxChars || 0)
    if (maxChars > 0) {
      return { hasMore, prefix, reset, messages: sliced.map(m => ({
        ...m,
        text: m.text.length > maxChars ? `${m.text.slice(0, maxChars)}…` : m.text,
      })) }
    }
    // Capture counters from the same snapshot as the visible page. A delta
    // refresh retains its prefix on the client unless it resets the cursor.
    const earlierUsage = options?.includeUsage && hasMore && sliced.length
      ? summarizeUsage(all.slice(0, all.indexOf(sliced[0]!))) : undefined
    return { messages: sliced, hasMore, prefix, reset: reset || Boolean(cursor && !options?.beforeSeq && hasMore),
      ...(earlierUsage ? { earlierUsage } : {}) }
  }

  initializeText(messages: Pick<MessageRecord, 'role' | 'text' | 'timestampMs'>[]) {
    if (this.historyRevision()) throw this.io.error('Destination already exists.', 'CETE_INVALID_ARGS')
    this.writeMessages(messages.map(({ role, text, timestampMs }, i) => ({
      role, text, timestampMs, status: 'done', seq: i + 1, id: 'msg-' + randomUUID().slice(0, 12),
    })))
  }

  /** Copy visible text only. Never replay a turn or carry over side effects and private state. */
  branchInto(destination: SessionHistory, messageId: string) {
    const all = this.readAllMessages()
    const index = all.findIndex(message => message.id === messageId)
    if (index < 0) throw this.io.error('Branch message not found.', 'CETE_NOT_FOUND')
    const prefix = all.slice(0, index + 1)
    const visible = branchableMessageIds(prefix)
    if (!visible.has(messageId)) throw this.io.error('Select a completed public message.', 'CETE_INVALID_ARGS')
    if (destination.historyRevision()) throw this.io.error('Branch destination already exists.', 'CETE_INVALID_ARGS')
    const snapshot = prefix.filter(m => visible.has(m.id)).map((m, i): MessageRecord => ({
      id: `msg-${randomUUID().slice(0, 12)}`, seq: i + 1, status: 'done',
      role: m.role, text: m.text, timestampMs: m.timestampMs,
      ...(m.notice && { notice: m.notice, taskReceipt: m.taskReceipt }),
      ...quoteFields(quotesOf(m)),
      ...(m.senderId ? { senderId: m.senderId } : {}),
      ...(m.senderName ? { senderName: m.senderName } : {}),
      ...(m.senderColor ? { senderColor: m.senderColor } : {}),
      ...(m.senderAvatar ? { senderAvatar: m.senderAvatar } : {}),
    }))
    destination.writeMessages(snapshot)
  }

  private messageFields(msg: MessageInput): Omit<MessageRecord, 'seq'> {
    return {
      id: msg.id ?? `msg-${randomUUID().slice(0, 12)}`,
      role: msg.role,
      ...quoteFields(quotesOf(msg)),
      ...(msg.notice && { notice: msg.notice, taskReceipt: msg.taskReceipt }),
      ...(msg.taskReceipt && msg.delivery && { delivery: msg.delivery }),
      ...(msg.crew ? { crew: msg.crew } : {}),
      ...(msg.reviewTaskId ? { reviewTaskId: msg.reviewTaskId } : {}),
      ...(msg.reviewTaskId && msg.reviewLimited ? { reviewLimited: true } : {}),
      ...(msg.reviewerBotId ? { reviewerBotId: msg.reviewerBotId } : {}),
      ...(msg.senderId ? { senderId: msg.senderId } : {}),
      ...(msg.senderName ? { senderName: msg.senderName } : {}),
      ...(msg.senderColor ? { senderColor: msg.senderColor } : {}),
      ...(msg.senderAvatar ? { senderAvatar: msg.senderAvatar } : {}),
      ...(msg.replyToBotId ? { replyToBotId: msg.replyToBotId } : {}),
      ...(msg.replyToBotName ? { replyToBotName: msg.replyToBotName } : {}),
      ...(msg.mentionedBotNames && msg.mentionedBotNames.length > 0 ? { mentionedBotNames: msg.mentionedBotNames } : {}),
      ...(typeof msg.round === 'number' && msg.round > 0 ? { round: msg.round } : {}),
      ...(msg.replyStart && { replyStart: msg.replyStart }),
      ...(msg.together ? { together: { id: msg.together.id, index: msg.together.index } } : {}),
      ...(msg.resumeContext ? { resumeContext: msg.resumeContext } : {}),
      ...(msg.handoffObjective ? { handoffObjective: msg.handoffObjective } : {}),
      ...(msg.dmFromBotId ? { dmFromBotId: msg.dmFromBotId } : {}),
      ...(msg.dmFromBotName ? { dmFromBotName: msg.dmFromBotName } : {}),
      ...(msg.dmFromColor ? { dmFromColor: msg.dmFromColor } : {}),
      ...(msg.dmFromAvatar ? { dmFromAvatar: msg.dmFromAvatar } : {}),
      ...(msg.finishedCommand ? { finishedCommand: msg.finishedCommand } : {}),
      text: msg.text,
      ...(msg.replyStages?.length ? { replyStages: msg.replyStages } : {}),
      ...(msg.reasoning ? { reasoning: msg.reasoning } : {}),
      ...(msg.changes?.length && { changes: msg.changes }),
      ...(msg.steps && msg.steps.length > 0 ? { steps: msg.steps } : {}),
      ...(msg.plan ? { plan: msg.plan } : {}),
      ...(typeof msg.thinkingMs === 'number' && msg.thinkingMs > 0 ? { thinkingMs: Math.round(msg.thinkingMs) } : {}),
      ...(typeof msg.durationMs === 'number' && msg.durationMs > 0 ? { durationMs: Math.round(msg.durationMs) } : {}),
      ...(msg.attachments && msg.attachments.length > 0 ? { attachments: msg.attachments } : {}),
      ...(msg.modelUsed ? { modelUsed: msg.modelUsed } : {}),
      ...(msg.modeUsed ? { modeUsed: msg.modeUsed } : {}),
      ...(msg.usage ? { usage: msg.usage } : {}),
      ...(msg.explicitSkillIds && msg.explicitSkillIds.length > 0 ? { explicitSkillIds: msg.explicitSkillIds } : {}),
      ...(msg.sharedDecisionRefs?.length ? { sharedDecisionRefs: msg.sharedDecisionRefs } : {}),
      ...(msg.contextTrace ? { contextTrace: msg.contextTrace } : {}),
      status: msg.status,
      ...(msg.abortedReason ? { abortedReason: msg.abortedReason } : {}),
      ...(msg.error ? { error: msg.error } : {}),
      timestampMs: msg.timestampMs ?? Date.now(),
    }
  }

  appendOnce(msg: MessageInput & { id: string }, requestId?: string) {
    if (!this.io.appendOnce) throw Error('History does not support durable delivery')
    return this.io.appendOnce(this.messageFields(msg), requestId)
  }

  appendMessage(msg: MessageInput, options?: { replaceMessageId?: string }): MessageRecord {
    const all = this.io.append && options?.replaceMessageId === undefined ? [] : this.readAllMessages()
    const replaceIndex = options?.replaceMessageId === undefined
      ? -1
      : all.findIndex(message => message.id === options.replaceMessageId)
    if (options?.replaceMessageId !== undefined && replaceIndex < 0) {
      throw this.io.error(`Message "${options.replaceMessageId}" not found for resume.`, 'CETE_NOT_FOUND')
    }
    const fields = this.messageFields(msg)
    if (this.io.append && replaceIndex < 0) return this.io.append(fields)
    const record = { ...fields, seq: (all.at(-1)?.seq ?? 0) + 1 }
    const removed: MessageRecord[] = []
    if (replaceIndex >= 0) {
      // Keep the original reply visible until the new history is ready to commit.
      const replaced = all[replaceIndex]!
      const compacted = this.getCompaction()
      if (compacted && replaced.seq <= compacted.upToSeq) this.clearCompaction()
      removed.push(...all.splice(replaceIndex, 1))
    }
    all.push(record)
    this.writeMessages(all)
    if (removed.length) this.io.discardVersions?.(removed)
    return record
  }

  getCompaction(): CompactionSummary | null {
    const raw = this.io.readCompaction()
    if (!raw || typeof raw.summary !== 'string' || !Number.isFinite(raw.upToSeq)) return null
    return raw
  }

  getCompactionWindow(keepRecent: number, beforeSeq = Infinity) {
    const revision = this.historyRevision()
    const existing = this.getCompaction()
    const candidates = this.range(existing?.upToSeq ?? 0, beforeSeq)
      .slice(0, -keepRecent)
      .filter(message => message.status === 'done' || message.text.trim())
    return { revision, existing, candidates }
  }

  commitCompaction(revision: string | undefined, record: CompactionSummary, count: number) {
    const current = this.getCompaction()
    if (this.historyRevision() !== revision || (current?.upToSeq ?? 0) >= record.upToSeq) {
      return { compaction: current, summarizedNow: 0 }
    }
    return { compaction: this.saveCompaction(record), summarizedNow: count }
  }

  saveCompaction(record: CompactionSummary): CompactionSummary {
    const clean: CompactionSummary = {
      upToSeq: Math.max(0, Math.floor(record.upToSeq)),
      summarizedCount: Math.max(0, Math.floor(record.summarizedCount)),
      summary: String(record.summary || '').trim(),
      updatedAtMs: record.updatedAtMs || Date.now(),
    }
    this.io.writeCompaction(clean)
    return clean
  }

  clearCompaction(): void {
    this.io.clearCompaction()
  }

  clearMessages(): { cleared: number } {
    const removed = this.readAllMessages()
    const count = removed.length
    this.writeMessages([])
    this.io.discardVersions?.(removed)
    this.clearCompaction()
    return { cleared: count }
  }

  deleteMessage(messageId: string, options?: { truncateAfter?: boolean }): { deletedCount: number; remaining: number } {
    const cleanId = String(messageId || '').trim()
    if (!cleanId) throw this.io.error('Message id is required.', 'CETE_INVALID_ARGS')
    const all = this.readAllMessages()
    const idx = all.findIndex(m => m.id === cleanId)
    if (idx < 0) throw this.io.error(`Message "${cleanId}" not found.`, 'CETE_NOT_FOUND')
    const next = options?.truncateAfter ? all.slice(0, idx) : [...all.slice(0, idx), ...all.slice(idx + 1)]
    const compacted = this.getCompaction()
    if (compacted && all[idx]!.seq <= compacted.upToSeq) this.clearCompaction()
    const deletedCount = all.length - next.length
    this.writeMessages(next)
    this.io.discardVersions?.(all.slice(idx, idx + deletedCount))
    return { deletedCount, remaining: next.length }
  }
}
