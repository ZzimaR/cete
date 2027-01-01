import type { DatabaseSync } from 'node:sqlite'
import type { MemoryRecord, MessageRecord } from '@cete/contracts/types.ts'
import { CeteError } from '../../errors.ts'
import { containsSecretPattern } from '@cete/contracts/secret-patterns.ts'
import { calendarDates } from '../lifecycle.ts'
import { indexRecord, rowToRecord, type MemoryAudience, type MemoryRow } from '../records.ts'
import { scopeFilter } from '../scoped.ts'
import type { CeteMemoryService } from '../service.ts'

/** Agreements quoted from a conversation, their topics and dated commitments. */
export class Agreements {
  private readonly database: () => DatabaseSync
  private readonly service: CeteMemoryService

  constructor(database: () => DatabaseSync, service: CeteMemoryService) {
    this.database = database
    this.service = service
  }

  has(id: string) {
    return !!this.database().prepare('SELECT 1 FROM agreement_members WHERE memory_id=?').get(id)
  }

  record(scope: 'bot' | 'room', scopeId: string, sourceMessageId: string, content: string,
    review: boolean, related?: MemoryRecord, tags?: string[], window?: { start: number; end: number; retain?: string[] },
    type: 'decision' | 'fact' = 'decision', sourceSessionId?: string, projectId?: string) {
    if (window && (scope !== 'bot' || review || window.end <= Date.now())) return 0
    const db = this.database()
    // A project can differ from what the whole room agreed. That adds a decision instead of changing theirs.
    const revised = related?.projectId === projectId ? related : undefined
    const previous = db.prepare(`
      SELECT content FROM memories WHERE scope=? AND scope_id=? AND dm_only=?
      AND status IN ('active','pending') AND (expires_at_ms IS NULL OR expires_at_ms>?)
      AND lesson_kind IS NULL AND project_id IS ? AND coalesce(source_session_id,'')=? ORDER BY created_at_ms DESC, rowid DESC LIMIT 1
    `).get(scope, scopeId, Number(scope === 'bot'), Date.now(), projectId ?? null, sourceSessionId ?? '')
    if (previous?.content === content || db.prepare(`
      SELECT 1 FROM memories WHERE scope=? AND scope_id=? AND source_conversation_id=? AND source_message_id=? LIMIT 1
    `).get(scope, scopeId, scopeId, sourceMessageId)) return 0
    this.service.insert({
      scope, scopeId, projectId, sourceConversationId: scopeId, sourceMessageId, sourceSessionId,
      type, content, tags, dmOnly: scope === 'bot',
      expiresAtMs: window?.end,
      status: review ? 'pending' : 'active',
      ...(review ? revised ? { suggestedAction: 'update', targetMemoryId: revised.id, previousContent: revised.content }
        : { suggestedAction: 'add' } : {}),
    }, {
      before: (_db, record) => { if (related) this.requireUnchanged(related, record) },
      after: (db, record) => { if (record.status === 'active') this.link(db, record, related, window) },
    })
    return 1
  }

  private requireUnchanged(related: MemoryRecord, record: MemoryRecord) {
    const active = this.service.require(related.id)
    if (!active.sourceMessageId || active.updatedAtMs !== related.updatedAtMs || active.content !== related.content ||
        active.scope !== record.scope || active.scopeId !== record.scopeId || active.sourceConversationId !== record.scopeId ||
        !!active.dmOnly !== !!record.dmOnly || (active.projectId && active.projectId !== record.projectId) || !['decision', 'fact'].includes(active.type) || active.lessonKind ||
        active.status !== 'active' || (active.expiresAtMs ?? Infinity) <= record.createdAtMs ||
        this.service.pendingChangeIds([active]).size) {
      throw new CeteError('约定已变化，无法关联。', 'CETE_INVALID_ARGS')
    }
  }

  private link(db: DatabaseSync, record: MemoryRecord, related?: MemoryRecord, window?: { start: number; retain?: string[] }) {
    const join = db.prepare('INSERT OR IGNORE INTO agreement_members(memory_id, topic) VALUES (?, ?)')
    if (related) join.run(related.id, related.id)
    const parent = related && db.prepare('SELECT topic FROM agreement_members WHERE memory_id=?').get(related.id)
    join.run(record.id, parent?.topic ?? record.id)
    // Preserve the evidence topic before retiring its old calendar entry.
    // A new observation can join the same topic without rescheduling it.
    if (!window) return
    if (related && db.prepare('SELECT 1 FROM memory_commitments WHERE memory_id=?').get(related.id)) {
      this.reschedule(db, related, record.id, window.retain ?? [])
    }
    db.prepare('INSERT INTO memory_commitments(memory_id, starts) VALUES (?, ?)').run(record.id, window.start)
  }

  // Source order is supplied by the host, not the time of model completion.
  recent(scope: 'bot' | 'room', scopeId: string, history: () => MessageRecord[], beforeSeq: number,
    open: MemoryRecord[] = [], matches: MemoryRecord[] = []) {
    const recent = this.service.list({ scope, scopeId, sourceConversationId: scopeId,
      availability: 'current', limit: 24 }).filter(m => m.type === 'decision' || m.type === 'fact')
    recent.push(...matches.filter(m => m.scope === scope && m.scopeId === scopeId && m.sourceConversationId === scopeId &&
      (m.type === 'decision' || m.type === 'fact')), ...open)
    if (!recent.length) return []
    const held = this.service.pendingChangeIds(recent)
    const bySource = new Map(recent.filter(m => m.sourceMessageId && !m.lessonKind && !held.has(m.id) &&
      (scope === 'room' || m.dmOnly) && m.content.length <= 400 && !containsSecretPattern(m.content))
      .map(m => [m.sourceMessageId, m]))
    const ordered: MemoryRecord[] = []
    for (const msg of history()) {
      const m = bySource.get(msg.id)
      if (m && msg.seq < beforeSeq && msg.role === 'user' && !msg.dmFromBotId && msg.status === 'done' &&
          msg.text.trim() === m.content) ordered.push(m)
    }
    let remaining = 800
    // Start with the closest earlier statements, then open commitments
    // and recent context. Restore source order before presenting them.
    const priority = new Set([...matches.slice(0, 4), ...open].map(m => m.id))
    const position = new Map([...priority].map((id, i) => [id, i]))
    const chosen = ordered.slice().reverse().sort((a, b) =>
      (position.get(a.id) ?? Infinity) - (position.get(b.id) ?? Infinity))
      .filter(m => {
        if (m.content.length > remaining) return false
        remaining -= m.content.length
        return true
      }).slice(0, 8)
    return ordered.filter(m => chosen.includes(m))
  }

  // Only supplement a compact revision history. A lone decision or several
  // independent notes do not justify expanding a query to the conversation.
  // Never substitute an arbitrary recent prefix for an oversized set.
  local(options: MemoryAudience, limit: number): MemoryRecord[] {
    const id = options.roomId ?? options.botId
    if (options.conversationId != null && options.conversationId !== id) return []
    const { whereSql, params } = scopeFilter({ ...options, localOnly: true })
    const rows = this.database().prepare(`
      SELECT m.*, a.topic FROM memories m JOIN agreement_members a ON a.memory_id = m.id
      WHERE ${whereSql} AND pinned = 0
        AND type IN ('decision', 'fact') AND source_conversation_id = ? AND source_message_id IS NOT NULL
      ORDER BY created_at_ms, m.rowid LIMIT ?
    `).all(...params, id, limit + 1) as unknown as Array<MemoryRow & { topic: string }>
    if (rows.length > limit || new Set(rows.map(r => r.topic)).size === rows.length) return []
    return rows.map(rowToRecord)
  }

  // Read the whole visible topic, including pins. A global row limit can
  // silently lose the oldest condition in one of several competing topics.
  peers(options: MemoryAudience, hits: string[]) {
    if (!hits.length) return []
    const { whereSql, params } = scopeFilter(options)
    const rows = this.database().prepare(`
      SELECT m.*, a.topic FROM memories m JOIN agreement_members a ON a.memory_id=m.id
      WHERE ${whereSql} AND a.topic IN (
        SELECT topic FROM agreement_members WHERE memory_id IN (SELECT value FROM json_each(?))
      ) ORDER BY m.updated_at_ms DESC, m.rowid DESC
    `).all(...params, JSON.stringify(hits)) as unknown as Array<MemoryRow & { topic: string }>
    return rows.map(r => ({ record: rowToRecord(r), topic: r.topic }))
  }

  commitments(botId: string) {
    const rows = this.database().prepare(`
      SELECT m.*, c.starts FROM memory_commitments c JOIN memories m ON m.id=c.memory_id
      WHERE scope='bot' AND scope_id=? AND source_conversation_id=? AND dm_only=1
        AND status='active' AND expires_at_ms>? ORDER BY c.starts, m.rowid
    `).all(botId, botId, Date.now()) as unknown as Array<MemoryRow & { starts: number }>
    return rows.map(row => ({ record: rowToRecord(row), starts: row.starts }))
  }

  nextCommitment(botId: string, history: () => MessageRecord[], now: number, projectId?: string, session?: string) {
    const open = this.commitments(botId).filter(c => c.starts <= now &&
      (!c.record.projectId || c.record.projectId === projectId) &&
      (session === undefined || (c.record.sourceSessionId ?? '') === session))
    if (!open.length) return
    const held = this.service.pendingChangeIds(open.map(c => c.record))
    const sources = new Map(open.map(c => [c.record.sourceMessageId, c.record]))
    const visible = new Set<string>()
    const loaded = new Set<string>()
    for (const message of history()) {
      if (message.status !== 'done') continue
      const source = sources.get(message.id)
      if (source && message.role === 'user' && !message.dmFromBotId && message.text.trim() === source.content) {
        visible.add(source.id)
      }
      if (message.role === 'bot' && message.timestampMs >= open[0]!.starts) {
        for (const item of message.contextTrace?.loadedMemories ?? []) loaded.add(item.id)
      }
    }
    return open.find(({ record: r }) => visible.has(r.id) && !held.has(r.id) && !loaded.has(r.id))?.record
  }

  closeCommitment(record: MemoryRecord) {
    const db = this.database()
    db.exec('SAVEPOINT close_commitment')
    try {
      const changed = this.service.pendingChangeIds([record]).size ? 0 : Number(db.prepare(`
        UPDATE memories SET status='archived', updated_at_ms=max(updated_at_ms+1, ?)
        WHERE id=? AND updated_at_ms=? AND scope='bot' AND scope_id=? AND dm_only=1
          AND status='active' AND id IN (SELECT memory_id FROM memory_commitments)
      `).run(Date.now(), record.id, record.updatedAtMs, record.scopeId ?? '').changes)
      if (changed) indexRecord(db, { ...record, status: 'archived' })
      db.exec('RELEASE close_commitment')
      return changed
    } catch (error) {
      db.exec('ROLLBACK TO close_commitment; RELEASE close_commitment')
      throw error
    }
  }

  commitmentDetails(owner: MemoryRecord, history: () => MessageRecord[]) {
    const spans = this.spans(owner)
    if (!spans.length) return []
    const live = new Map(history().filter(m => m.role === 'user' && m.status === 'done' && !m.dmFromBotId)
      .map(m => [m.id, m.text.trim()]))
    return spans.filter(s => live.get(s.messageId) === s.content).map(s => s.text)
  }

  // Only selected ranges travel with a reschedule. Old deadlines and unrelated
  // text never become new memories or enter the search index.
  private spans(owner: MemoryRecord) {
    const rows = this.database().prepare(`
      SELECT s.origin, s.pos, s.size, m.content, m.source_message_id AS messageId
      FROM commitment_spans s JOIN memories m ON m.id=s.origin
      WHERE s.owner=? AND m.status='archived' AND m.scope='bot' AND m.dm_only=1
        AND m.scope_id=? AND m.source_conversation_id=? ORDER BY s.rowid
    `).all(owner.id, owner.scopeId!, owner.scopeId!) as unknown as Array<{
      origin: string; pos: number; size: number; content: string; messageId: string
    }>
    return rows.map(r => ({ ...r, text: r.content.slice(r.pos, r.pos + r.size) }))
  }

  private reschedule(db: DatabaseSync, old: MemoryRecord, id: string, retain: string[]) {
    const sources = [{ origin: old.id, pos: 0, text: old.content }, ...this.spans(old)]
    if (!this.closeCommitment(old)) throw new CeteError('待办已变化。', 'CETE_INVALID_ARGS')
    const save = db.prepare('INSERT OR IGNORE INTO commitment_spans(owner, origin, pos, size) VALUES (?, ?, ?, ?)')
    for (const quote of retain) {
      if (calendarDates(quote).length || /\d\s*[:：]\s*\d|[\d一二三四五六七八九十两]\s*(?:点|时)/u.test(quote) ||
          containsSecretPattern(quote)) continue
      const source = sources.find(s => s.text.includes(quote))
      if (source) save.run(id, source.origin, source.pos + source.text.indexOf(quote), quote.length)
    }
  }
}
