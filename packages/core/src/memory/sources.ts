import type { DatabaseSync } from 'node:sqlite'
import type { MemoryRecord, MessageRecord } from '@cete/contracts/types.ts'
import { containsSecretPattern } from '@cete/contracts/secret-patterns.ts'
import { confidential } from './coda/decision.ts'
import { rowToRecord, type MemoryRow } from './records.ts'
import { scopeFilter } from './scoped.ts'
import type { CeteMemoryService } from './service.ts'

// From journal-recall. Only a user can supply a personal fact.
export function personalSource(m: MessageRecord, bot: string, now: number) {
  return m.status === 'done' && m.role === 'user' && m.timestampMs <= now &&
    (!('conversationId' in m) || m.conversationId === bot) && !m.dmFromBotId &&
    !m.handoffObjective && !m.reviewTaskId && !m.sharedDecisionRefs?.length && !m.outdatedBasis &&
    !m.steps?.length && !m.attachments?.length && !!m.text.trim() && m.text.trim().length <= 800 &&
    !containsSecretPattern(m.text)
}

/** The messages behind saved memories, and whether each may still be quoted. */
export class MemorySources {
  private readonly database: () => DatabaseSync
  private readonly service: CeteMemoryService

  constructor(database: () => DatabaseSync, service: CeteMemoryService) {
    this.database = database
    this.service = service
  }

  // Same audience as the frozen reader. When Coda owns calendar decisions,
  // active dated commitments also go through its privacy and timing checks.
  records(botId: string, nowMs: number, session: string, project?: { id?: string }): MemoryRecord[] {
    const { whereSql, params } = scopeFilter({ botId, nowMs, localOnly: true, includeBotMemory: true, everyProject: !project, projectId: project?.id })
    const rows = this.database().prepare(`
      SELECT * FROM memories WHERE ${whereSql} AND source_conversation_id=?
        AND source_message_id IS NOT NULL AND lesson_kind IS NULL AND pinned=0
        AND type IN ('decision','fact') AND length(content)<=800
        AND coalesce(source_session_id,'')=?
      ORDER BY created_at_ms DESC, rowid DESC LIMIT 16384
    `).all(...params, botId, session) as unknown as MemoryRow[]
    const records = rows.map(rowToRecord)
    const held = this.service.pendingChangeIds(records)
    return records.filter(r => !held.has(r.id) && !containsSecretPattern(r.content))
  }

  // Metadata only, including unavailable rows. Never hydrate a withdrawn quote.
  protectedIds(bot: string, session: string) {
    const rows = this.database().prepare(`
      SELECT source_message_id AS message FROM memories WHERE scope='bot' AND scope_id=? AND dm_only=1
        AND source_conversation_id=? AND coalesce(source_session_id,'')=? AND source_message_id IS NOT NULL
      UNION SELECT message FROM memory_withdrawals WHERE bot=? AND session=?
    `).all(bot, bot, session, bot, session) as Array<{ message: string }>
    return new Set(rows.map(r => r.message))
  }

  /**
   * Whether each managed source may still appear in the short-term chat window.
   * Saving a message must not erase it from the conversation. Deleting, archiving or
   * holding it must. Automatic commitment expiry only ends its reminders.
   */
  states(bot: string, session: string, now: number) {
    const db = this.database()
    const states = new Map<string, { withheld: boolean; edited?: string[] }>()
    const rows = db.prepare(`
      SELECT * FROM memories WHERE scope='bot' AND scope_id=? AND dm_only=1
        AND source_conversation_id=? AND coalesce(source_session_id,'')=? AND source_message_id IS NOT NULL
    `).all(bot, bot, session) as unknown as MemoryRow[]
    const held = this.service.pendingChangeIds(rows.map(rowToRecord))
    const edited = new Set((db.prepare(`SELECT DISTINCT h.memory_id AS id FROM memory_history h
      JOIN memories m ON m.id=h.memory_id WHERE m.scope='bot' AND m.scope_id=?`).all(bot) as Array<{ id: string }>).map(r => r.id))
    const dated = new Set((db.prepare(`SELECT c.memory_id AS id FROM memory_commitments c
      JOIN memories m ON m.id=c.memory_id WHERE m.scope='bot' AND m.scope_id=?`).all(bot) as Array<{ id: string }>).map(r => r.id))
    for (const row of rows) {
      const state = states.get(row.source_message_id!) ?? { withheld: false }
      if (row.status === 'archived' || held.has(row.id) || confidential.test(row.content) ||
          row.expires_at_ms != null && row.expires_at_ms <= now && !dated.has(row.id)) state.withheld = true
      if (edited.has(row.id)) (state.edited ??= []).push(row.content)
      states.set(row.source_message_id!, state)
    }
    for (const { message } of db.prepare('SELECT message FROM memory_withdrawals WHERE bot=? AND session=?')
      .all(bot, session) as Array<{ message: string }>) states.set(message, { withheld: true })
    return states
  }

  /** Live versions of cited memories. A missing entry was deleted, archived, expired or held. */
  cited(ids: string[], now: number) {
    const rows = this.database().prepare(`SELECT * FROM memories WHERE id IN (SELECT value FROM json_each(?))
      AND status='active' AND (expires_at_ms IS NULL OR expires_at_ms>?)`).all(JSON.stringify(ids), now) as unknown as MemoryRow[]
    const records = rows.map(rowToRecord)
    const held = this.service.pendingChangeIds(records)
    return new Map(records.filter(r => !held.has(r.id)).map(r => [r.id, r]))
  }

  version() {
    const db = this.database()
    return db.prepare('SELECT total_changes() AS local, data_version AS remote FROM pragma_data_version').get()
  }
}
