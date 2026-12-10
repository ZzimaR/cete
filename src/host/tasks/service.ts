import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import type { CollabTaskRecord, CollabTaskStatus, InboxItemKind, InboxItemRecord } from '../../shared/types.ts'
import { CeteError } from '../errors.ts'

const require = createRequire(import.meta.url)

const MAX_OBJECTIVE_CHARS = 4_000
const MAX_RESULT_CHARS = 24_000
const MAX_INBOX_BODY_CHARS = 8_000

export interface CreateCollabTaskInput {
  parentTaskId?: string
  conversationId: string
  conversationName?: string
  requesterId: string
  requesterName: string
  ownerId: string
  ownerName: string
  objective: string
  mode?: 'sync' | 'async' | 'public'
}

export interface ListCollabTasksFilter {
  status?: CollabTaskStatus | 'active' | 'all'
  ownerId?: string
  conversationId?: string
  parentTaskId?: string
  limit?: number
}

export interface PushInboxInput {
  recipientId?: string
  fromBotId?: string
  fromBotName?: string
  conversationId?: string
  conversationName?: string
  taskId?: string
  kind: InboxItemKind
  title: string
  body: string
}

export interface ListInboxFilter {
  recipientId?: string
  unreadOnly?: boolean
  limit?: number
}

interface TaskRow {
  id: string
  parent_task_id: string | null
  conversation_id: string
  conversation_name: string | null
  requester_id: string
  requester_name: string
  owner_id: string
  owner_name: string
  objective: string
  mode: string
  status: string
  result: string | null
  error: string | null
  created_at_ms: number
  started_at_ms: number | null
  completed_at_ms: number | null
  updated_at_ms: number
}

interface InboxRow {
  id: string
  recipient_id: string
  from_bot_id: string | null
  from_bot_name: string | null
  conversation_id: string | null
  conversation_name: string | null
  task_id: string | null
  kind: string
  title: string
  body: string
  read: number
  created_at_ms: number
}

function rowToTask(row: TaskRow): CollabTaskRecord {
  return {
    id: row.id,
    ...(row.parent_task_id ? { parentTaskId: row.parent_task_id } : {}),
    conversationId: row.conversation_id,
    ...(row.conversation_name ? { conversationName: row.conversation_name } : {}),
    requesterId: row.requester_id,
    requesterName: row.requester_name,
    ownerId: row.owner_id,
    ownerName: row.owner_name,
    objective: row.objective,
    mode: row.mode === 'public' ? 'public' : row.mode === 'sync' ? 'sync' : 'async',
    status: row.status as CollabTaskStatus,
    ...(row.result !== null ? { result: row.result } : {}),
    ...(row.error !== null ? { error: row.error } : {}),
    createdAtMs: row.created_at_ms,
    ...(row.started_at_ms !== null ? { startedAtMs: row.started_at_ms } : {}),
    ...(row.completed_at_ms !== null ? { completedAtMs: row.completed_at_ms } : {}),
    updatedAtMs: row.updated_at_ms,
  }
}

function rowToInbox(row: InboxRow): InboxItemRecord {
  return {
    id: row.id,
    recipientId: row.recipient_id,
    ...(row.from_bot_id ? { fromBotId: row.from_bot_id } : {}),
    ...(row.from_bot_name ? { fromBotName: row.from_bot_name } : {}),
    ...(row.conversation_id ? { conversationId: row.conversation_id } : {}),
    ...(row.conversation_name ? { conversationName: row.conversation_name } : {}),
    ...(row.task_id ? { taskId: row.task_id } : {}),
    kind: row.kind as InboxItemKind,
    title: row.title,
    body: row.body,
    read: row.read === 1,
    createdAtMs: row.created_at_ms,
  }
}

export class CeteTaskInboxService {
  private db: DatabaseSync | null = null
  private readonly dbPath: string

  constructor(private readonly dataDir: string) {
    this.dbPath = join(dataDir, 'tasks.sqlite')
  }

  private ensureDb(): DatabaseSync {
    if (this.db) return this.db
    mkdirSync(this.dataDir, { recursive: true })
    const sqlite = require('node:sqlite') as { DatabaseSync: new (path: string) => DatabaseSync }
    const db = new sqlite.DatabaseSync(this.dbPath)
    db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      PRAGMA busy_timeout = 5000;

      CREATE TABLE IF NOT EXISTS collab_tasks (
        id TEXT PRIMARY KEY,
        parent_task_id TEXT,
        conversation_id TEXT NOT NULL,
        conversation_name TEXT,
        requester_id TEXT NOT NULL,
        requester_name TEXT NOT NULL,
        owner_id TEXT NOT NULL,
        owner_name TEXT NOT NULL,
        objective TEXT NOT NULL,
        mode TEXT NOT NULL DEFAULT 'async',
        status TEXT NOT NULL DEFAULT 'pending',
        result TEXT,
        error TEXT,
        created_at_ms INTEGER NOT NULL,
        started_at_ms INTEGER,
        completed_at_ms INTEGER,
        updated_at_ms INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_collab_tasks_status ON collab_tasks(status, updated_at_ms DESC);
      CREATE INDEX IF NOT EXISTS idx_collab_tasks_conv ON collab_tasks(conversation_id, created_at_ms DESC);
      CREATE INDEX IF NOT EXISTS idx_collab_tasks_owner ON collab_tasks(owner_id, created_at_ms DESC);
      CREATE INDEX IF NOT EXISTS idx_collab_tasks_parent ON collab_tasks(parent_task_id);

      CREATE TABLE IF NOT EXISTS inbox_items (
        id TEXT PRIMARY KEY,
        recipient_id TEXT NOT NULL DEFAULT 'user',
        from_bot_id TEXT,
        from_bot_name TEXT,
        conversation_id TEXT,
        conversation_name TEXT,
        task_id TEXT,
        kind TEXT NOT NULL,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        read INTEGER NOT NULL DEFAULT 0,
        created_at_ms INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_inbox_recipient_read ON inbox_items(recipient_id, read, created_at_ms DESC);
      CREATE INDEX IF NOT EXISTS idx_inbox_task ON inbox_items(task_id);
    `)
    this.db = db
    return db
  }

  dispose(): void {
    if (!this.db) return
    try {
      this.db.close()
    } catch {}
    this.db = null
  }

  createTask(input: CreateCollabTaskInput): CollabTaskRecord {
    const objective = String(input.objective || '').trim().slice(0, MAX_OBJECTIVE_CHARS)
    if (!objective) {
      throw new CeteError('Task objective cannot be empty.', 'CETE_INVALID_ARGS')
    }
    const db = this.ensureDb()
    const now = Date.now()
    const id = `task-${randomUUID().slice(0, 10)}`
    const mode = input.mode === 'public' ? 'public' : input.mode === 'sync' ? 'sync' : 'async'
    db.prepare(`
      INSERT INTO collab_tasks (
        id, parent_task_id, conversation_id, conversation_name,
        requester_id, requester_name, owner_id, owner_name,
        objective, mode, status, created_at_ms, updated_at_ms
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)
    `).run(
      id,
      input.parentTaskId ?? null,
      input.conversationId,
      input.conversationName ?? null,
      input.requesterId,
      input.requesterName,
      input.ownerId,
      input.ownerName,
      objective,
      mode,
      now,
      now,
    )
    return this.getTask(id)!
  }

  getTask(id: string): CollabTaskRecord | undefined {
    const db = this.ensureDb()
    const row = db.prepare('SELECT * FROM collab_tasks WHERE id = ?').get(id) as TaskRow | undefined
    return row ? rowToTask(row) : undefined
  }

  listTasks(filter: ListCollabTasksFilter = {}): CollabTaskRecord[] {
    const db = this.ensureDb()
    const clauses: string[] = []
    const params: Array<string | number> = []

    if (filter.status === 'active') {
      clauses.push(`status IN ('pending', 'running', 'waiting')`)
    } else if (filter.status && filter.status !== 'all') {
      clauses.push('status = ?')
      params.push(filter.status)
    }
    if (filter.ownerId) {
      clauses.push('owner_id = ?')
      params.push(filter.ownerId)
    }
    if (filter.conversationId) {
      clauses.push('conversation_id = ?')
      params.push(filter.conversationId)
    }
    if (filter.parentTaskId) {
      clauses.push('parent_task_id = ?')
      params.push(filter.parentTaskId)
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : ''
    const limit = Math.min(Math.max(filter.limit ?? 60, 1), 200)
    const rows = db.prepare(
      `SELECT * FROM collab_tasks ${where} ORDER BY created_at_ms DESC LIMIT ?`,
    ).all(...params, limit) as unknown as TaskRow[]
    return rows.map(rowToTask)
  }

  countActiveTasks(): number {
    const db = this.ensureDb()
    const row = db.prepare(`SELECT COUNT(*) AS cnt FROM collab_tasks WHERE status IN ('pending', 'running', 'waiting')`).get() as { cnt: number } | undefined
    return Number(row?.cnt ?? 0)
  }

  markRunning(id: string): CollabTaskRecord | undefined {
    const db = this.ensureDb()
    const now = Date.now()
    db.prepare(`
      UPDATE collab_tasks
      SET status = 'running', started_at_ms = COALESCE(started_at_ms, ?), updated_at_ms = ?
      WHERE id = ? AND status IN ('pending', 'waiting')
    `).run(now, now, id)
    return this.getTask(id)
  }

  markCompleted(id: string, result: string): CollabTaskRecord | undefined {
    const db = this.ensureDb()
    const now = Date.now()
    const clipped = String(result ?? '').trim().slice(0, MAX_RESULT_CHARS)
    db.prepare(`
      UPDATE collab_tasks
      SET status = 'completed', result = ?, error = NULL, completed_at_ms = ?, updated_at_ms = ?
      WHERE id = ? AND status IN ('pending', 'running', 'waiting')
    `).run(clipped, now, now, id)
    return this.getTask(id)
  }

  markFailed(id: string, error: string): CollabTaskRecord | undefined {
    const db = this.ensureDb()
    const now = Date.now()
    const clipped = String(error ?? 'Task failed').trim().slice(0, 2000)
    db.prepare(`
      UPDATE collab_tasks
      SET status = 'failed', error = ?, completed_at_ms = ?, updated_at_ms = ?
      WHERE id = ? AND status IN ('pending', 'running', 'waiting')
    `).run(clipped, now, now, id)
    return this.getTask(id)
  }

  markCancelled(id: string): CollabTaskRecord | undefined {
    const db = this.ensureDb()
    const now = Date.now()
    db.prepare(`
      UPDATE collab_tasks
      SET status = 'cancelled', completed_at_ms = ?, updated_at_ms = ?
      WHERE id = ? AND status IN ('pending', 'running', 'waiting')
    `).run(now, now, id)
    return this.getTask(id)
  }

  deleteTask(id: string): boolean {
    const db = this.ensureDb()
    const res = db.prepare('DELETE FROM collab_tasks WHERE id = ?').run(id)
    return Number(res.changes ?? 0) > 0
  }

  pushInbox(input: PushInboxInput): InboxItemRecord {
    const db = this.ensureDb()
    const now = Date.now()
    const id = `inb-${randomUUID().slice(0, 10)}`
    const recipientId = (input.recipientId || 'user').trim()
    const title = String(input.title || '任务更新').trim().slice(0, 200)
    const body = String(input.body || '').trim().slice(0, MAX_INBOX_BODY_CHARS)
    db.prepare(`
      INSERT INTO inbox_items (
        id, recipient_id, from_bot_id, from_bot_name,
        conversation_id, conversation_name, task_id,
        kind, title, body, read, created_at_ms
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
    `).run(
      id,
      recipientId,
      input.fromBotId ?? null,
      input.fromBotName ?? null,
      input.conversationId ?? null,
      input.conversationName ?? null,
      input.taskId ?? null,
      input.kind,
      title,
      body,
      now,
    )
    const row = db.prepare('SELECT * FROM inbox_items WHERE id = ?').get(id) as unknown as InboxRow
    return rowToInbox(row)
  }

  listInbox(filter: ListInboxFilter = {}): InboxItemRecord[] {
    const db = this.ensureDb()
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
      `SELECT * FROM inbox_items ${where} ORDER BY created_at_ms DESC LIMIT ?`,
    ).all(...params, limit) as unknown as InboxRow[]
    return rows.map(rowToInbox)
  }

  getUnreadCount(recipientId = 'user'): number {
    const db = this.ensureDb()
    const row = db.prepare('SELECT COUNT(*) AS cnt FROM inbox_items WHERE recipient_id = ? AND read = 0').get(recipientId) as { cnt: number } | undefined
    return Number(row?.cnt ?? 0)
  }

  markRead(id: string): boolean {
    const db = this.ensureDb()
    const res = db.prepare('UPDATE inbox_items SET read = 1 WHERE id = ?').run(id)
    return Number(res.changes ?? 0) > 0
  }

  markAllRead(recipientId = 'user'): number {
    const db = this.ensureDb()
    const res = db.prepare('UPDATE inbox_items SET read = 1 WHERE recipient_id = ? AND read = 0').run(recipientId)
    return Number(res.changes ?? 0)
  }

  deleteInboxItem(id: string): boolean {
    const db = this.ensureDb()
    const res = db.prepare('DELETE FROM inbox_items WHERE id = ?').run(id)
    return Number(res.changes ?? 0) > 0
  }
}
