import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import type {
  CollabTaskRecord,
  CollabTaskStatus,
  CollabTaskTerminationReason,
  InboxItemKind,
  InboxItemRecord,
} from '../../shared/types.ts'
import { CeteError } from '../errors.ts'

const require = createRequire(import.meta.url)

const MAX_OBJECTIVE_CHARS = 4_000
const MAX_RESULT_CHARS = 24_000
const MAX_INBOX_BODY_CHARS = 8_000

export interface CreateCollabTaskInput {
  wakeKey?: string
  parentTaskId?: string
  chainId?: string
  conversationId: string
  conversationName?: string
  requesterId: string
  requesterName: string
  ownerId: string
  ownerName: string
  objective: string
  mode?: 'sync' | 'async' | 'public'
  dependsOnTaskIds?: string[]
  notifyBotId?: string
  notifyBotName?: string
  hopCount?: number
  timeoutSec?: number
  runnerId?: string
  postResultToConversation?: boolean
  leaseExpiresAtMs?: number
  initialStatus?: 'pending' | 'waiting'
}

export interface ListCollabTasksFilter {
  status?: CollabTaskStatus | 'active' | 'all'
  ownerId?: string
  conversationId?: string
  parentTaskId?: string
  chainId?: string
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
  chain_id: string | null
  conversation_id: string
  conversation_name: string | null
  requester_id: string
  requester_name: string
  owner_id: string
  owner_name: string
  objective: string
  mode: string
  status: string
  depends_on_json: string | null
  notify_bot_id: string | null
  notify_bot_name: string | null
  hop_count: number | null
  timeout_sec: number | null
  termination_reason: string | null
  runner_id: string | null
  post_result: number
  lease_expires_at_ms: number | null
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

function parseStringArray(raw: string | null | undefined): string[] | undefined {
  if (!raw) return undefined
  try {
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return undefined
    const items = parsed.map(x => String(x || '').trim()).filter(Boolean)
    return items.length > 0 ? items : undefined
  } catch {
    return undefined
  }
}

function rowToTask(row: TaskRow): CollabTaskRecord {
  const dependsOnTaskIds = parseStringArray(row.depends_on_json)
  return {
    id: row.id,
    ...(row.parent_task_id ? { parentTaskId: row.parent_task_id } : {}),
    ...(row.post_result === 0 ? { postResultToConversation: false } : {}),
    ...(row.chain_id ? { chainId: row.chain_id } : {}),
    conversationId: row.conversation_id,
    ...(row.conversation_name ? { conversationName: row.conversation_name } : {}),
    requesterId: row.requester_id,
    requesterName: row.requester_name,
    ownerId: row.owner_id,
    ownerName: row.owner_name,
    objective: row.objective,
    mode: row.mode === 'public' ? 'public' : row.mode === 'sync' ? 'sync' : 'async',
    status: row.status as CollabTaskStatus,
    ...(dependsOnTaskIds ? { dependsOnTaskIds } : {}),
    ...(row.notify_bot_id ? { notifyBotId: row.notify_bot_id } : {}),
    ...(row.notify_bot_name ? { notifyBotName: row.notify_bot_name } : {}),
    ...(typeof row.hop_count === 'number' && row.hop_count > 0 ? { hopCount: row.hop_count } : {}),
    ...(typeof row.timeout_sec === 'number' && row.timeout_sec > 0 ? { timeoutSec: row.timeout_sec } : {}),
    ...(row.termination_reason ? { terminationReason: row.termination_reason as CollabTaskTerminationReason } : {}),
    ...(row.runner_id ? { runnerId: row.runner_id } : {}),
    ...(typeof row.lease_expires_at_ms === 'number' && row.lease_expires_at_ms > 0 ? { leaseExpiresAtMs: row.lease_expires_at_ms } : {}),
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

  get database(): DatabaseSync {
    return this.ensureDb()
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
        chain_id TEXT,
        conversation_id TEXT NOT NULL,
        conversation_name TEXT,
        requester_id TEXT NOT NULL,
        requester_name TEXT NOT NULL,
        owner_id TEXT NOT NULL,
        owner_name TEXT NOT NULL,
        objective TEXT NOT NULL,
        mode TEXT NOT NULL DEFAULT 'async',
        status TEXT NOT NULL DEFAULT 'pending',
        depends_on_json TEXT,
        notify_bot_id TEXT,
        notify_bot_name TEXT,
        hop_count INTEGER NOT NULL DEFAULT 0,
        timeout_sec INTEGER,
        termination_reason TEXT,
        runner_id TEXT,
        lease_expires_at_ms INTEGER,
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

      CREATE TABLE IF NOT EXISTS pending_task_notices (
        task_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        payload TEXT NOT NULL,
        PRIMARY KEY (task_id, kind)
      );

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
    // Serialize schema inspection and migration across hosts.
    db.exec('BEGIN IMMEDIATE')
    try {
      const cols = new Set(
        (db.prepare('PRAGMA table_info(collab_tasks)').all() as Array<{ name: string }>).map(c => c.name),
      )
      const migrations: Array<[string, string]> = [
        ['guidance', "ALTER TABLE collab_tasks ADD COLUMN guidance TEXT NOT NULL DEFAULT ''"],
        ['post_result', 'ALTER TABLE collab_tasks ADD COLUMN post_result INTEGER NOT NULL DEFAULT 1'],
        ['chain_id', 'ALTER TABLE collab_tasks ADD COLUMN chain_id TEXT'],
        ['depends_on_json', 'ALTER TABLE collab_tasks ADD COLUMN depends_on_json TEXT'],
        ['notify_bot_id', 'ALTER TABLE collab_tasks ADD COLUMN notify_bot_id TEXT'],
        ['notify_bot_name', 'ALTER TABLE collab_tasks ADD COLUMN notify_bot_name TEXT'],
        ['hop_count', 'ALTER TABLE collab_tasks ADD COLUMN hop_count INTEGER NOT NULL DEFAULT 0'],
        ['timeout_sec', 'ALTER TABLE collab_tasks ADD COLUMN timeout_sec INTEGER'],
        ['termination_reason', 'ALTER TABLE collab_tasks ADD COLUMN termination_reason TEXT'],
        ['runner_id', 'ALTER TABLE collab_tasks ADD COLUMN runner_id TEXT'],
        ['lease_expires_at_ms', 'ALTER TABLE collab_tasks ADD COLUMN lease_expires_at_ms INTEGER'],
      ]
      for (const [col, sql] of migrations) {
        if (!cols.has(col)) db.exec(sql)
      }
      db.exec('CREATE INDEX IF NOT EXISTS idx_collab_tasks_chain ON collab_tasks(chain_id, created_at_ms ASC)')
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      db.close()
      throw error
    }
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

  transaction(write: () => void) {
    const db = this.ensureDb()
    db.exec('BEGIN IMMEDIATE')
    try {
      write()
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }

  createTask(input: CreateCollabTaskInput): CollabTaskRecord {
    const objective = String(input.objective || '').trim().slice(0, MAX_OBJECTIVE_CHARS)
    if (!objective) {
      throw new CeteError('Task objective cannot be empty.', 'CETE_INVALID_ARGS')
    }
    const db = this.ensureDb()
    const now = Date.now()
    const id = input.wakeKey ?? `task-${randomUUID().slice(0, 10)}`
    const mode = input.mode === 'public' ? 'public' : input.mode === 'sync' ? 'sync' : 'async'
    const deps = [...new Set((input.dependsOnTaskIds ?? []).map(s => String(s || '').trim()).filter(Boolean))]
    const status = input.initialStatus ?? (deps.length > 0 ? 'waiting' : 'pending')
    const hopCount = typeof input.hopCount === 'number' && Number.isFinite(input.hopCount) ? Math.max(0, Math.floor(input.hopCount)) : 0
    const timeoutSec = typeof input.timeoutSec === 'number' && Number.isFinite(input.timeoutSec) && input.timeoutSec > 0
      ? Math.round(input.timeoutSec)
      : null
    const inserted = db.prepare(`
      INSERT INTO collab_tasks (
        id, parent_task_id, chain_id, conversation_id, conversation_name,
        requester_id, requester_name, owner_id, owner_name,
        objective, mode, status, depends_on_json,
        notify_bot_id, notify_bot_name, hop_count, timeout_sec,
        runner_id, lease_expires_at_ms, post_result,
        created_at_ms, updated_at_ms
      )
      SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
      WHERE NOT EXISTS (
        SELECT 1 FROM json_each(?) AS dep
        LEFT JOIN collab_tasks AS upstream ON upstream.id = dep.value AND upstream.conversation_id = ?
        WHERE upstream.id IS NULL
      ) ON CONFLICT(id) DO NOTHING
    `).run(
      id,
      input.parentTaskId ?? null,
      input.chainId ?? null,
      input.conversationId,
      input.conversationName ?? null,
      input.requesterId,
      input.requesterName,
      input.ownerId,
      input.ownerName,
      objective,
      mode,
      status,
      deps.length > 0 ? JSON.stringify(deps) : null,
      input.notifyBotId ?? null,
      input.notifyBotName ?? null,
      hopCount,
      timeoutSec,
      input.runnerId ?? null,
      input.leaseExpiresAtMs ?? null,
      input.postResultToConversation === false ? 0 : 1,
      now,
      now,
      JSON.stringify(deps),
      input.conversationId,
    )
    if (!inserted.changes && input.wakeKey) {
      const existing = this.getTask(id)
      if (existing) return existing
    }
    if (!inserted.changes) throw new CeteError('Task dependencies must still exist in the same conversation.', 'CETE_INVALID_ARGS')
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
      clauses.push(`status IN ('pending', 'running', 'waiting', 'paused')`)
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
    if (filter.chainId) {
      clauses.push('chain_id = ?')
      params.push(filter.chainId)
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
    const row = db.prepare(`SELECT COUNT(*) AS cnt FROM collab_tasks WHERE status IN ('pending', 'running', 'waiting', 'paused')`).get() as { cnt: number } | undefined
    return Number(row?.cnt ?? 0)
  }

  countChainTasks(conversationId: string, chainId: string): number {
    const db = this.ensureDb()
    const row = db.prepare('SELECT COUNT(*) AS cnt FROM collab_tasks WHERE conversation_id = ? AND chain_id = ?').get(conversationId, chainId) as { cnt: number } | undefined
    return Number(row?.cnt ?? 0)
  }

  claimAsync(id: string, runner: string, expires: number): boolean {
    const now = Date.now()
    const result = this.ensureDb().prepare(`
      UPDATE collab_tasks SET status = 'running', runner_id = ?, lease_expires_at_ms = ?,
        started_at_ms = COALESCE(started_at_ms, ?), updated_at_ms = ?
      WHERE id = ? AND mode = 'async' AND status IN ('waiting', 'pending')
    `).run(runner, expires, now, now, id)
    return result.changes === 1
  }

  nextPending(ownerId: string): CollabTaskRecord | undefined {
    const row = this.ensureDb().prepare(`
      SELECT * FROM collab_tasks WHERE owner_id=? AND mode='async' AND status='pending'
      ORDER BY created_at_ms, rowid LIMIT 1
    `).get(ownerId) as TaskRow | undefined
    return row && rowToTask(row)
  }

  markReady(id: string) {
    this.ensureDb().prepare("UPDATE collab_tasks SET status='pending' WHERE id=? AND status='waiting'").run(id)
  }

  enqueueResume(id: string): boolean {
    return this.ensureDb().prepare(`
      UPDATE collab_tasks SET status = 'pending', updated_at_ms = ?
      WHERE id = ? AND mode = 'async' AND status = 'paused'
    `).run(Date.now(), id).changes === 1
  }

  pauseAsync(id: string, checkpoint: string): boolean {
    return this.ensureDb().prepare(`
      UPDATE collab_tasks SET status = 'paused', runner_id = NULL, lease_expires_at_ms = NULL,
        guidance = guidance || ?, updated_at_ms = ?
      WHERE id = ? AND mode = 'async' AND status = 'running'
    `).run(checkpoint, Date.now(), id).changes === 1
  }

  enqueueGuidance(id: string, text: string): boolean {
    return this.ensureDb().prepare(`
      UPDATE collab_tasks SET guidance = guidance || ?, updated_at_ms = ?
      WHERE id = ? AND mode = 'async' AND status IN ('pending','waiting','running','paused')
        AND length(guidance) + length(?) <= 24000
    `).run(text, Date.now(), id, text).changes === 1
  }

  // Keep the full instruction history for retries and resume. A lost claim returns undefined.
  guidanceForRunner(id: string, runner: string): string | undefined {
    const row = this.ensureDb().prepare(`
      SELECT guidance FROM collab_tasks WHERE id = ? AND runner_id = ? AND status = 'running'
    `).get(id, runner) as { guidance: string } | undefined
    return row?.guidance
  }

  finishAsync(id: string, runner: string, guidance: string, text: string, failure?: 'timeout' | 'error'): CollabTaskRecord | undefined {
    const now = Date.now()
    // A concurrent instruction invalidates a successful result until the worker consumes it.
    const row = this.ensureDb().prepare(`
      UPDATE collab_tasks SET status = ?, termination_reason = ?, result = ?, error = ?,
        completed_at_ms = ?, updated_at_ms = ?, lease_expires_at_ms = NULL
      WHERE id = ? AND runner_id = ? AND status = 'running' AND (? OR guidance = ?)
      RETURNING *
    `).get(failure ? 'failed' : 'completed', failure ?? 'completed',
      failure ? null : text.trim().slice(0, MAX_RESULT_CHARS), failure ? text.slice(0, 2000) : null,
      now, now, id, runner, failure ? 1 : 0, guidance) as unknown as TaskRow | undefined
    return row && rowToTask(row)
  }

  markRunning(id: string): CollabTaskRecord | undefined {
    const db = this.ensureDb()
    const now = Date.now()
    db.prepare(`
      UPDATE collab_tasks
      SET status = 'running',
          started_at_ms = COALESCE(started_at_ms, ?),
          updated_at_ms = ?
      WHERE id = ? AND status IN ('pending', 'waiting')
    `).run(now, now, id)
    return this.getTask(id)
  }

  renewLease(id: string, runnerId: string, leaseExpiresAtMs: number): boolean {
    const db = this.ensureDb()
    const now = Date.now()
    const res = db.prepare(`
      UPDATE collab_tasks
      SET lease_expires_at_ms = ?, updated_at_ms = ?
      WHERE id = ? AND runner_id = ? AND status IN ('pending', 'running')
    `).run(leaseExpiresAtMs, now, id, runnerId)
    return Number(res.changes ?? 0) > 0
  }

  markCompleted(id: string, result: string): CollabTaskRecord | undefined {
    const db = this.ensureDb()
    const now = Date.now()
    const clipped = String(result ?? '').trim().slice(0, MAX_RESULT_CHARS)
    db.prepare(`
      UPDATE collab_tasks
      SET status = 'completed', termination_reason = 'completed', result = ?, error = NULL, completed_at_ms = ?, updated_at_ms = ?
      WHERE id = ? AND status IN ('pending', 'running', 'waiting')
    `).run(clipped, now, now, id)
    return this.getTask(id)
  }

  // Do not overwrite another host's successful claim after inspecting a waiting task.
  failWaiting(id: string, error: string): CollabTaskRecord | undefined {
    const now = Date.now()
    const row = this.ensureDb().prepare(`
      UPDATE collab_tasks SET status = 'failed', termination_reason = 'error', error = ?,
        completed_at_ms = ?, updated_at_ms = ?
      WHERE id = ? AND status IN ('waiting','pending') RETURNING *
    `).get(error.slice(0, 2000), now, now, id) as unknown as TaskRow | undefined
    return row && rowToTask(row)
  }

  markFailed(id: string, error: string, reason: 'timeout' | 'error' = 'error'): CollabTaskRecord | undefined {
    const db = this.ensureDb()
    const now = Date.now()
    const clipped = String(error ?? 'Task failed').trim().slice(0, 2000)
    db.prepare(`
      UPDATE collab_tasks
      SET status = 'failed', termination_reason = ?, error = ?, completed_at_ms = ?, updated_at_ms = ?
      WHERE id = ? AND status IN ('pending', 'running', 'waiting')
    `).run(reason, clipped, now, now, id)
    return this.getTask(id)
  }

  markCancelled(id: string, error?: string): CollabTaskRecord | undefined {
    const db = this.ensureDb()
    const now = Date.now()
    const clipped = error ? String(error).trim().slice(0, 2000) : null
    const row = db.prepare(`
      UPDATE collab_tasks
      SET status = 'cancelled', termination_reason = 'user_cancelled', error = COALESCE(?, error), completed_at_ms = ?, updated_at_ms = ?
      WHERE id = ? AND status IN ('pending', 'running', 'waiting', 'paused')
      RETURNING *
    `).get(clipped, now, now, id) as unknown as TaskRow | undefined
    return row && rowToTask(row)
  }

  appendObjectiveNote(id: string, note: string): CollabTaskRecord | undefined {
    const existing = this.getTask(id)
    if (!existing) return undefined
    const merged = `${existing.objective}\n\n${note}`.trim().slice(0, MAX_OBJECTIVE_CHARS)
    const db = this.ensureDb()
    const now = Date.now()
    db.prepare(`UPDATE collab_tasks SET objective = ?, updated_at_ms = ? WHERE id = ?`).run(merged, now, id)
    return this.getTask(id)
  }

  /**
   * Reconcile stale running async tasks whose host lease has expired (or was never leased).
   * Tasks actively leased by another live host (`lease_expires_at_ms > now`) are NEVER touched!
   */
  reconcileInterruptedTasks(nowMs = Date.now()) {
    const db = this.ensureDb()
    const stale = db.prepare(
      `SELECT * FROM collab_tasks
       WHERE mode = 'async'
         AND status = 'running'
         AND (lease_expires_at_ms IS NULL OR lease_expires_at_ms <= ?)
       ORDER BY created_at_ms ASC`,
    ).all(nowMs) as unknown as TaskRow[]
    const interruptedIds: string[] = []
    const cascadedIds: string[] = []
    for (const row of stale) {
      const updated = db.prepare(`
        UPDATE collab_tasks SET status = 'failed', termination_reason = 'error',
          error = '宿主重启或租约过期，后台任务已中断', completed_at_ms = ?, updated_at_ms = ?
        WHERE id = ? AND status = 'running' AND runner_id IS ?
          AND (lease_expires_at_ms IS NULL OR lease_expires_at_ms <= ?)
      `).run(nowMs, nowMs, row.id, row.runner_id, nowMs)
      if (updated.changes) interruptedIds.push(row.id)
    }
    // Cascade to waiting tasks whose dependencies are now failed/cancelled/missing
    const ready = new Map<string, CollabTaskRecord>()
    let changed = true
    while (changed) {
      changed = false
      const waiting = db.prepare(
        `SELECT * FROM collab_tasks WHERE status IN ('pending','waiting') AND mode = 'async' ORDER BY created_at_ms, rowid`,
      ).all() as unknown as TaskRow[]
      for (const row of waiting) {
        const task = rowToTask(row)
        const check = this.evaluateDependencies(task)
        if (check.ready && task.mode === 'async') ready.set(task.id, task)
        if (check.failedDeps.length > 0 || check.missingDepIds.length > 0) {
          const failParts = [
            ...check.failedDeps.map(d => `${d.id}(@${d.ownerName}:${d.status})`),
            ...check.missingDepIds.map(id => `${id}(不存在)`),
          ]
          if (this.failWaiting(task.id, `前置依赖任务已中断或未完成：${failParts.join(', ')}`)) {
            cascadedIds.push(task.id)
            changed = true
          }
        }
      }
    }
    return { interruptedIds, cascadedIds, ready: [...ready.values()] }
  }

  listDependentTasks(upstream: CollabTaskRecord): CollabTaskRecord[] {
    const db = this.ensureDb()
    const rows = db.prepare(
      `SELECT * FROM collab_tasks WHERE conversation_id = ? AND status = 'waiting' AND depends_on_json IS NOT NULL ORDER BY created_at_ms ASC`,
    ).all(upstream.conversationId) as unknown as TaskRow[]
    return rows
      .map(rowToTask)
      .filter(t => t.dependsOnTaskIds?.includes(upstream.id))
  }

  evaluateDependencies(task: CollabTaskRecord): { ready: boolean; failedDeps: CollabTaskRecord[]; missingDepIds: string[] } {
    const deps = task.dependsOnTaskIds ?? []
    if (deps.length === 0) return { ready: true, failedDeps: [], missingDepIds: [] }
    const failedDeps: CollabTaskRecord[] = []
    const missingDepIds: string[] = []
    let allCompleted = true
    for (const depId of deps) {
      const dep = this.getTask(depId)
      if (!dep || dep.conversationId !== task.conversationId) {
        missingDepIds.push(depId)
        allCompleted = false
      } else if (dep.status === 'failed' || dep.status === 'cancelled') {
        failedDeps.push(dep)
        allCompleted = false
      } else if (dep.status !== 'completed') {
        allCompleted = false
      }
    }
    return { ready: allCompleted && failedDeps.length === 0 && missingDepIds.length === 0, failedDeps, missingDepIds }
  }

  deleteTask(id: string): boolean {
    const db = this.ensureDb()
    const res = db.prepare(`
      DELETE FROM collab_tasks
      WHERE id = ? AND status IN ('completed','failed','cancelled')
      AND NOT EXISTS (
        SELECT 1 FROM collab_tasks AS downstream, json_each(downstream.depends_on_json) AS dep
        WHERE dep.value = ? AND downstream.status IN ('pending','waiting','running','paused')
      )
    `).run(id, id)
    if (!res.changes && db.prepare(`
      SELECT 1 FROM collab_tasks AS downstream, json_each(downstream.depends_on_json) AS dep
      WHERE dep.value = ? AND downstream.status IN ('pending','waiting','running','paused')
    `).get(id)) {
      throw new CeteError('该任务仍有未结束的下游依赖，暂时无法删除。', 'CETE_RUN_ACTIVE')
    }
    return Number(res.changes ?? 0) > 0
  }

  deferNotice(input: PushInboxInput): void {
    if (!input.taskId || input.kind === 'note') return
    this.ensureDb().prepare(`
      INSERT OR IGNORE INTO pending_task_notices (task_id, kind, payload) VALUES (?, ?, ?)
    `).run(input.taskId, input.kind, JSON.stringify({ ...input, body: input.body.slice(0, MAX_INBOX_BODY_CHARS) }))
  }

  retryNotices(): void {
    const db = this.ensureDb()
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
          const input = JSON.parse(String(row.payload)) as PushInboxInput
          const delivered = db.prepare('SELECT 1 FROM inbox_items WHERE task_id = ? AND kind = ?').get(item.task_id, item.kind)
          if (!delivered && this.getTask(item.task_id)) this.pushInbox(input)
        }
        db.exec('COMMIT')
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    }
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
