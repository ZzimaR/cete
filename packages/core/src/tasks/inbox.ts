import { randomUUID } from 'node:crypto'
import { formatNotice } from '@cete/contracts/notice.ts'
import type { DatabaseSync } from 'node:sqlite'
import type { InboxItemKind, InboxItemRecord } from '@cete/contracts/types.ts'
import { INBOX_PREVIEW, rowToInbox, type InboxRow, type ListInboxFilter, type PushInboxInput } from './records.ts'
import type { CeteTaskInboxService } from './service.ts'

/** Notices for the user, including those waiting for a second delivery attempt. */
export class TaskInbox {
  private readonly database: () => DatabaseSync
  private readonly tasks: CeteTaskInboxService

  constructor(database: () => DatabaseSync, tasks: CeteTaskInboxService) {
    this.database = database
    this.tasks = tasks
  }

  push(input: PushInboxInput): InboxItemRecord {
    const db = this.database()
    const now = Date.now()
    const id = `inb-${randomUUID().slice(0, 10)}`
    const recipientId = (input.recipientId || 'user').trim()
    const title = String(input.title || '任务更新').trim().slice(0, 200)
    const bodyNotice = typeof input.body === 'object' ? input.body : undefined
    const body = bodyNotice ? formatNotice(bodyNotice) : String(input.body ?? '')
    db.prepare(`
      INSERT INTO inbox_items (
        id, recipient_id, from_bot_id, from_bot_name,
        conversation_id, session_id, conversation_name, task_id,
        kind, title, body, body_notice_json, read, created_at_ms
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
    `).run(
      id,
      recipientId,
      input.fromBotId ?? null,
      input.fromBotName ?? null,
      input.conversationId ?? null,
      input.sessionId ?? (input.taskId ? this.tasks.getTask(input.taskId, true)?.sessionId : undefined) ?? null,
      input.conversationName ?? null,
      input.taskId ?? null,
      input.kind,
      title,
      body,
      bodyNotice ? JSON.stringify(bodyNotice) : null,
      now,
    )
    const row = db.prepare('SELECT * FROM inbox_items WHERE id = ?').get(id) as unknown as InboxRow
    return rowToInbox(row)
  }

  list(filter: ListInboxFilter = {}): InboxItemRecord[] {
    const db = this.database()
    const clauses: string[] = []
    const params: Array<string | number> = []
    if (filter.recipientId) {
      clauses.push('recipient_id = ?')
      params.push(filter.recipientId)
    }
    if (filter.unreadOnly) {
      clauses.push('read = 0')
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : ''
    const limit = Math.min(Math.max(filter.limit ?? 80, 1), 200)
    const rows = db.prepare(
      `SELECT ${filter.preview ? INBOX_PREVIEW : '*'} FROM inbox_items ${where} ORDER BY created_at_ms DESC LIMIT ?`,
    ).all(...params, limit) as unknown as InboxRow[]
    return rows.map(rowToInbox)
  }

  unreadCount(recipientId = 'user'): number {
    const db = this.database()
    const row = db.prepare('SELECT COUNT(*) AS cnt FROM inbox_items WHERE recipient_id = ? AND read = 0').get(recipientId) as { cnt: number } | undefined
    return Number(row?.cnt ?? 0)
  }

  markRead(id: string): boolean {
    const db = this.database()
    const res = db.prepare('UPDATE inbox_items SET read = 1 WHERE id = ?').run(id)
    return Number(res.changes ?? 0) > 0
  }

  markAllRead(recipientId = 'user'): number {
    const db = this.database()
    const res = db.prepare('UPDATE inbox_items SET read = 1 WHERE recipient_id = ? AND read = 0').run(recipientId)
    return Number(res.changes ?? 0)
  }

  remove(id: string): boolean {
    const db = this.database()
    const res = db.prepare('DELETE FROM inbox_items WHERE id = ?').run(id)
    return Number(res.changes ?? 0) > 0
  }

  defer(input: PushInboxInput): void {
    if (!input.taskId || input.kind === 'note') return
    this.database().prepare(`
      INSERT OR IGNORE INTO pending_task_notices (task_id, kind, payload) VALUES (?, ?, ?)
    `).run(input.taskId, input.kind, JSON.stringify(input))
  }

  retryDeferred(): void {
    const db = this.database()
    const pending = db.prepare('SELECT task_id, kind FROM pending_task_notices LIMIT 50').all() as Array<{
      task_id: string
      kind: InboxItemKind
    }>
    for (const item of pending) {
      db.exec('BEGIN IMMEDIATE')
      try {
        const row = db.prepare(`
          DELETE FROM pending_task_notices WHERE task_id = ? AND kind = ? RETURNING payload
        `).get(item.task_id, item.kind)
        if (row) {
          let input: PushInboxInput | undefined
          try {
            input = JSON.parse(String(row.payload)) as PushInboxInput
          } catch (parseErr) {
            console.warn(`[cete] discarding malformed pending task notice ${item.task_id}/${item.kind}:`, parseErr)
          }
          if (input) {
            const delivered = db.prepare('SELECT 1 FROM inbox_items WHERE task_id = ? AND kind = ?').get(item.task_id, item.kind)
            if (!delivered && this.tasks.getTask(item.task_id)) this.push(input)
          }
        }
        db.exec('COMMIT')
      } catch (error) {
        try { db.exec('ROLLBACK') } catch {}
        console.warn(`[cete] retryNotices failed for ${item.task_id}/${item.kind}:`, error)
      }
    }
  }
}
