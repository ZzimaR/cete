import type { RecallEvidence } from '../memory/evidence.ts'
import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import type { DatabaseSync, StatementSync } from 'node:sqlite'
import type {
  TaskAcceptance, TaskTextField, TaskTextPage, ReviewEntry, TaskQuestion, MessageRecord,
  CollabTaskRecord,
  CollabTaskStatus,
  CollabTaskTerminationReason,
  InboxItemKind,
  InboxItemRecord,
  TaskIssue,
} from '@cete/contracts/types.ts'
import { prepareDelivery, resultHeading } from './acceptance.ts'
import { CeteError } from '../errors.ts'

const require = createRequire(import.meta.url)

// Only list projections and read windows are bounded. SQLite holds the original text.
const PREVIEW = 800
const PAGE = 6000

// Only a claimed reviewer may load the unpublished candidate, never a task list or status tool.
export interface ReviewSubmission extends RecallEvidence, Pick<MessageRecord, 'text' | 'durationMs' | 'modelUsed' | 'usage' | 'changes' | 'steps' | 'contextTrace' | 'reasoning'> {
  toolFree?: boolean
  proofs: string[]
}

// Append the decision in the same guarded write that pauses or reserves a retry.
const WITH_REVIEW = `CASE WHEN ? IS NULL THEN acceptance_json ELSE json_insert(
  json_insert(acceptance_json, '$.reviews', json('[]')), '$.reviews[#]', json(?)) END`

// Steering and rejection must fence a late reviewer and return the draft to the original worker.
const INVALIDATE_REVIEW = `
  status=CASE WHEN review_phase IS NOT NULL AND status='running' THEN 'pending' ELSE status END,
  runner_id=CASE WHEN review_phase IS NULL THEN runner_id END,
  lease_expires_at_ms=CASE WHEN review_phase IS NULL THEN lease_expires_at_ms END,
  checkpoint=CASE WHEN submission_json IS NULL THEN checkpoint ELSE substr(json_extract(submission_json,'$.text'),1,3000) END,
  review_phase=NULL, review_at_ms=NULL, submission_json=NULL`

export interface CreateCollabTaskInput {
  sessionId?: string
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
  acceptance?: CollabTaskRecord['acceptance']
  verifierId?: string
  inspectOnly?: boolean
  leaseExpiresAtMs?: number
  initialStatus?: 'pending' | 'waiting'
}

export interface ListCollabTasksFilter {
  sessionId?: string
  results?: boolean
  beforeResult?: string
  taskId?: string
  reviewsOnly?: boolean
  preview?: boolean
  status?: CollabTaskStatus | 'active' | 'all'
  ownerId?: string
  conversationId?: string
  parentTaskId?: string
  chainId?: string
  limit?: number
}

export interface PushInboxInput {
  sessionId?: string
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
  preview?: boolean
  recipientId?: string
  unreadOnly?: boolean
  limit?: number
}

interface TaskRow {
  session_id: string | null
  result_more?: number
  objective_more?: number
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
  acceptance_json: string | null
  verifier_id: string | null
  inspect_only: number
  pause_reason: string | null
  review_phase: 'plan' | 'review' | null
  review_at_ms: number | null
  question_json: string | null
  answers_json: string | null
  checkpoint: string | null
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
  session_id: string | null
  body_more?: number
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

const taskPreview = (limit: number) => `id, parent_task_id, chain_id, conversation_id, session_id, conversation_name, requester_id, requester_name,
  owner_id, owner_name, mode, status, depends_on_json, notify_bot_id, notify_bot_name, hop_count,
  timeout_sec, termination_reason, runner_id, acceptance_json, verifier_id, inspect_only,
  pause_reason, review_phase, review_at_ms, question_json, answers_json,
  post_result, lease_expires_at_ms, error, created_at_ms, started_at_ms,
  completed_at_ms, updated_at_ms,
  substr(objective, 1, ${PREVIEW}) AS objective, substr(objective, ${PREVIEW + 1}, 1) != '' AS objective_more,
  substr(result, 1, ${limit}) AS result, substr(result, ${limit + 1}, 1) != '' AS result_more`
const TASK_PREVIEW = taskPreview(PREVIEW)

const INBOX_PREVIEW = `id, recipient_id, from_bot_id, from_bot_name, conversation_id, session_id, conversation_name, task_id, kind,
  title, read, created_at_ms,
  substr(body, 1, ${PREVIEW}) AS body, substr(body, ${PREVIEW + 1}, 1) != '' AS body_more`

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
    ...(row.objective_more ? { objectiveMore: true } : {}),
    ...(row.result_more ? { resultMore: true } : {}),
    id: row.id,
    ...(row.review_phase ? { reviewPhase: row.review_phase, reviewQueuedAtMs: row.review_at_ms! } : {}),
    ...(row.question_json ? { question: JSON.parse(row.question_json) } : {}),
    ...(row.answers_json ? { answers: JSON.parse(row.answers_json) } : {}),
    ...(row.parent_task_id ? { parentTaskId: row.parent_task_id } : {}),
    ...(row.acceptance_json ? { acceptance: JSON.parse(row.acceptance_json) } : {}),
    ...(row.verifier_id ? { verifierId: row.verifier_id } : {}),
    ...(row.inspect_only ? { inspectOnly: true } : {}),
    ...(row.post_result === 0 ? { postResultToConversation: false } : {}),
    ...(row.chain_id ? { chainId: row.chain_id } : {}),
    ...(row.session_id ? { sessionId: row.session_id } : {}),
    conversationId: row.conversation_id,
    ...(row.conversation_name ? { conversationName: row.conversation_name } : {}),
    requesterId: row.requester_id,
    requesterName: row.requester_name,
    ownerId: row.owner_id,
    ownerName: row.owner_name,
    objective: row.objective,
    mode: row.mode === 'public' ? 'public' : row.mode === 'sync' ? 'sync' : 'async',
    status: row.status as CollabTaskStatus,
    ...(row.status === 'paused' && (row.pause_reason === 'interrupted' || row.pause_reason === 'file_conflict' || row.pause_reason === 'verification')
      ? { pauseReason: row.pause_reason } : {}),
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
    ...(row.body_more ? { bodyMore: true } : {}),
    id: row.id,
    recipientId: row.recipient_id,
    ...(row.from_bot_id ? { fromBotId: row.from_bot_id } : {}),
    ...(row.from_bot_name ? { fromBotName: row.from_bot_name } : {}),
    ...(row.session_id ? { sessionId: row.session_id } : {}),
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
  private dependencyQuery?: StatementSync
  private readonly dbPath: string

  constructor(private readonly dataDir: string,
    private readonly revisions?: (room: string, refs: NonNullable<RecallEvidence['decisionRefs']>) => string[] | undefined,
  ) {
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

      CREATE TABLE IF NOT EXISTS accepted_artifacts (
        task_id TEXT PRIMARY KEY,
        payload TEXT NOT NULL
      );
      CREATE TRIGGER IF NOT EXISTS remove_task_artifacts AFTER DELETE ON collab_tasks
      BEGIN
        DELETE FROM accepted_artifacts WHERE task_id = OLD.id;
      END;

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
      if (!db.prepare('PRAGMA table_info(inbox_items)').all().some(col => col.name === 'session_id')) {
        db.exec('ALTER TABLE inbox_items ADD COLUMN session_id TEXT')
      }
      const migrations: Array<[string, string]> = [
        ['session_id', 'ALTER TABLE collab_tasks ADD COLUMN session_id TEXT'],
        ['acceptance_json', 'ALTER TABLE collab_tasks ADD COLUMN acceptance_json TEXT'],
        ['verifier_id', 'ALTER TABLE collab_tasks ADD COLUMN verifier_id TEXT'],
        ['inspect_only', 'ALTER TABLE collab_tasks ADD COLUMN inspect_only INTEGER NOT NULL DEFAULT 0'],
        ['pause_reason', 'ALTER TABLE collab_tasks ADD COLUMN pause_reason TEXT'],
        ['review_phase', 'ALTER TABLE collab_tasks ADD COLUMN review_phase TEXT'],
        ['review_at_ms', 'ALTER TABLE collab_tasks ADD COLUMN review_at_ms INTEGER'],
        ['submission_json', 'ALTER TABLE collab_tasks ADD COLUMN submission_json TEXT'],
        ['decision_refs_json', 'ALTER TABLE collab_tasks ADD COLUMN decision_refs_json TEXT'],
        ['question_json', 'ALTER TABLE collab_tasks ADD COLUMN question_json TEXT'],
        ['answers_json', 'ALTER TABLE collab_tasks ADD COLUMN answers_json TEXT'],
        ['checkpoint', 'ALTER TABLE collab_tasks ADD COLUMN checkpoint TEXT'],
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
      // Deleting a cancelled stage must not restore write access to a later review.
      // Keep only the chain identity until its last record is removed.
      db.exec(`
        CREATE TABLE IF NOT EXISTS cancelled_task_chains (
          conversation_id TEXT NOT NULL, chain_id TEXT NOT NULL,
          PRIMARY KEY (conversation_id, chain_id)
        );
        CREATE TRIGGER IF NOT EXISTS remember_deleted_cancellation AFTER DELETE ON collab_tasks
        WHEN OLD.chain_id IS NOT NULL
        BEGIN
          INSERT OR IGNORE INTO cancelled_task_chains
            SELECT OLD.conversation_id, OLD.chain_id WHERE OLD.status = 'cancelled';
          DELETE FROM cancelled_task_chains
            WHERE conversation_id = OLD.conversation_id AND chain_id = OLD.chain_id
            AND NOT EXISTS (SELECT 1 FROM collab_tasks
              WHERE conversation_id = OLD.conversation_id AND chain_id = OLD.chain_id);
        END;
      `)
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
    this.dependencyQuery = undefined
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
    const objective = String(input.objective || '')
    if (!objective.trim()) {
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
        id, parent_task_id, chain_id, conversation_id, session_id, conversation_name,
        requester_id, requester_name, owner_id, owner_name,
        objective, mode, status, depends_on_json,
        notify_bot_id, notify_bot_name, hop_count, timeout_sec,
        runner_id, lease_expires_at_ms, post_result, verifier_id, inspect_only, acceptance_json,
        created_at_ms, updated_at_ms
      )
      SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
      WHERE NOT EXISTS (
        SELECT 1 FROM json_each(?) AS dep
        LEFT JOIN collab_tasks AS upstream ON upstream.id = dep.value AND upstream.conversation_id = ? AND upstream.session_id IS ?
        WHERE upstream.id IS NULL
      ) ON CONFLICT(id) DO NOTHING
    `).run(
      id,
      input.parentTaskId ?? null,
      input.chainId ?? null,
      input.conversationId,
      input.sessionId ?? null,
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
      input.verifierId ?? null,
      input.inspectOnly ? 1 : 0,
      input.acceptance ? JSON.stringify(input.acceptance) : null,
      now,
      now,
      JSON.stringify(deps),
      input.conversationId,
      input.sessionId ?? null,
    )
    if (!inserted.changes && input.wakeKey) {
      const existing = this.getTask(id)
      if (existing?.conversationId === input.conversationId && existing.sessionId === input.sessionId) return existing
    }
    if (!inserted.changes) throw new CeteError('Task dependencies must still exist in the same conversation.', 'CETE_INVALID_ARGS')
    return this.getTask(id)!
  }

  getTask(id: string, preview = false, resultLimit = PREVIEW): CollabTaskRecord | undefined {
    const db = this.ensureDb()
    const columns = preview && Number.isSafeInteger(resultLimit) && resultLimit > PREVIEW
      ? taskPreview(Math.min(PAGE, resultLimit)) : TASK_PREVIEW
    const row = db.prepare(`SELECT ${preview ? columns : '*'} FROM collab_tasks WHERE id = ?`).get(id) as TaskRow | undefined
    return row ? rowToTask(row) : undefined
  }

  changedDecisions(room: string, refs: RecallEvidence['decisionRefs']) {
    if (!refs?.length) return []
    try { return this.revisions?.(room, refs) }
    catch { return undefined }
  }

  outdatedResults(tasks: CollabTaskRecord[]): Set<string> {
    const ids = tasks.filter(t => t.status === 'completed' && t.result).map(t => t.id)
    if (!ids.length) return new Set()
    const linked = this.ensureDb().prepare(
      'SELECT id, conversation_id, decision_refs_json FROM collab_tasks WHERE decision_refs_json IS NOT NULL AND id IN (SELECT value FROM json_each(?))',
    ).all(JSON.stringify(ids)) as Array<{ id: string; conversation_id: string; decision_refs_json: string }>
    return new Set(linked.filter(row =>
      this.changedDecisions(row.conversation_id, JSON.parse(row.decision_refs_json))?.length !== 0,
    ).map(row => row.id))
  }

  // References stay in the task store. A retired release must not be reintroduced
  // as evidence via an old result, including results of dependent tasks.
  canReuseResult(id: string, room: string, collect?: RecallEvidence['decisionRefs']): boolean {
    const row = this.ensureDb().prepare(
      'SELECT decision_refs_json FROM collab_tasks WHERE id=? AND conversation_id=?',
    ).get(id, room) as { decision_refs_json: string | null } | undefined
    if (!row?.decision_refs_json) return true
    const refs = JSON.parse(row.decision_refs_json) as NonNullable<RecallEvidence['decisionRefs']>
    if (this.changedDecisions(room, refs)?.length !== 0) return false
    collect?.push(...refs)
    return true
  }

  // Offsets count Unicode code points, as in SQLite substr(). Fetch one extra character
  // to detect the last page without scanning the entire value for its length.
  readText(id: string, scope: string, field: TaskTextField, offset: number, download = false, pageSize = PAGE): TaskTextPage {
    if (!Number.isSafeInteger(pageSize) || !Number.isSafeInteger(offset) || offset < 0 || offset > 0x7fffffff || !['body', 'objective', 'result'].includes(field)) {
      throw new CeteError('Invalid text field or offset.', 'CETE_INVALID_ARGS')
    }
    const source = field === 'body' ? 'inbox_items WHERE recipient_id' : 'collab_tasks WHERE conversation_id'
    const size = Math.max(1, Math.min(PAGE, pageSize))
    const projection = download ? field : `substr(${field}, ${offset + 1}, ${size + 1})`
    const row = this.ensureDb().prepare(`SELECT ${projection} AS content FROM ${source} = ? AND id = ?`).get(scope, id)
    if (typeof row?.content !== 'string') throw new CeteError('Content not found.', 'CETE_NOT_FOUND')
    if (download) return { text: row.content }
    const chars = Array.from(row.content)
    return chars.length > size ? { text: chars.slice(0, size).join(''), nextOffset: offset + size } : { text: row.content }
  }

  // Literal search uses the same scoped rows and Unicode offsets as readText. Only
  // the surrounding excerpt crosses the SQLite boundary, even for a large report.
  findText(id: string, scope: string, field: 'objective' | 'result', offset: number, query: unknown) {
    if ((field !== 'objective' && field !== 'result') || typeof query !== 'string' ||
        !query.trim() || query.length > 200 || query.includes('\0') ||
        !Number.isSafeInteger(offset) || offset < 0 || offset >= 0x7fffffff) {
      throw new CeteError('Invalid text search.', 'CETE_INVALID_ARGS')
    }
    const row = this.ensureDb().prepare(`
      WITH hit AS MATERIALIZED (
        SELECT id, instr(substr(${field}, ? + 1), ?) AS pos
        FROM collab_tasks WHERE id = ? AND conversation_id = ? AND ${field} IS NOT NULL
      )
      SELECT pos, CASE WHEN pos > 0 THEN substr(${field}, max(1, ? + pos - 160), 900) END AS excerpt
      FROM hit JOIN collab_tasks USING (id)
    `).get(offset, query, id, scope, offset)
    if (!row) throw new CeteError('Content not found.', 'CETE_NOT_FOUND')
    if (!row.pos) return { found: false }
    const matchOffset = offset + Number(row.pos) - 1
    return { found: true, matchOffset, startOffset: Math.max(0, matchOffset - 160), text: row.excerpt, nextOffset: matchOffset + 1 }
  }

  // Scan only active task metadata. Never read private submissions or invoke an agent.
  issues(rooms: ReadonlyMap<string, ReadonlySet<string>>, now = Date.now()): TaskIssue[] {
    const rows = this.ensureDb().prepare(`
      SELECT id, conversation_id, session_id, owner_id, owner_name, substr(objective,1,120) AS objective,
        status, pause_reason, review_phase, review_at_ms, updated_at_ms, depends_on_json,
        question_json IS NOT NULL AS question, json_extract(acceptance_json,'$.reviewer.id') AS reviewer
      FROM collab_tasks WHERE mode='async' AND status IN ('pending','running','waiting','paused')
      ORDER BY updated_at_ms, id`).all() as unknown as (Pick<TaskRow,
        'id' | 'conversation_id' | 'session_id' | 'owner_id' | 'owner_name' | 'objective' | 'status' | 'pause_reason' |
        'review_phase' | 'review_at_ms' | 'updated_at_ms' | 'depends_on_json'> &
        { question: number; reviewer: string | null })[]
    const issues = new Map<string, TaskIssue>()
    for (const row of rows) {
      const members = rooms.get(row.conversation_id)
      if (!members) continue
      const minutes = Math.max(0, Math.floor((now - (row.review_at_ms ?? row.updated_at_ms)) / 60000))
      let reason: TaskIssue['reason'] | undefined
      if (!members.has(row.owner_id) || (row.reviewer && !members.has(row.reviewer))) reason = 'missing'
      else if (row.question) reason = 'answer'
      else if (row.status === 'paused') {
        if (row.pause_reason === 'verification' && row.review_phase === 'review') reason = 'review_interrupted'
        else if (row.pause_reason === 'verification' || row.pause_reason === 'file_conflict' || row.pause_reason === 'interrupted') reason = row.pause_reason
      } else if (row.status === 'pending' && row.review_phase && minutes >= 30) reason = row.review_phase
      if (reason) issues.set(row.id, {
        taskId: row.id, conversationId: row.conversation_id, ...(row.session_id && { sessionId: row.session_id }), ownerId: row.owner_id, ownerName: row.owner_name,
        objective: row.objective.split('\n')[0]!, reason, minutes, blocked: 0,
      })
    }
    for (const row of rows) {
      if (row.status !== 'waiting') continue
      for (const id of parseStringArray(row.depends_on_json) ?? []) {
        const issue = issues.get(id)
        if (issue?.conversationId === row.conversation_id) issue.blocked++
      }
    }
    return [...issues.values()].sort((a, b) => Number(b.reason === 'answer') - Number(a.reason === 'answer')
      || b.blocked - a.blocked || b.minutes - a.minutes)
  }

  listTasks(filter: ListCollabTasksFilter = {}): CollabTaskRecord[] {
    const db = this.ensureDb()
    const clauses: string[] = []
    const params: Array<string | number> = []

    if (filter.results) {
      clauses.push("mode = 'async' AND status = 'completed'")
      if (filter.beforeResult) {
        clauses.push(`(coalesce(completed_at_ms,updated_at_ms),id) < (
          SELECT coalesce(completed_at_ms,updated_at_ms),id FROM collab_tasks WHERE id=? AND conversation_id=? AND status='completed')`)
        params.push(filter.beforeResult, filter.conversationId ?? '')
      }
    }
    if (filter.taskId) {
      clauses.push('id = ?')
      params.push(filter.taskId)
    }
    if (filter.reviewsOnly) clauses.push("json_extract(acceptance_json, '$.reviewer.id') IS NOT NULL")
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
    if (filter.conversationId || filter.sessionId) {
      clauses.push("COALESCE(session_id, '') = ?")
      params.push(filter.sessionId ?? '')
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
    // Prioritize active work before LIMIT, even when newer tasks are paused.
    const priority = filter.status === 'active' ? "CASE WHEN question_json IS NOT NULL THEN 0 WHEN status='running' THEN 1 WHEN status='pending' THEN 2 WHEN status='waiting' THEN 3 ELSE 4 END, " : ''
    const limit = Math.min(Math.max(filter.limit ?? 60, 1), 200)
    const rows = db.prepare(
      `SELECT ${filter.preview ? TASK_PREVIEW : '*'} FROM collab_tasks ${where} ORDER BY ${filter.results
        ? 'coalesce(completed_at_ms,updated_at_ms) DESC, id DESC' : priority + 'created_at_ms DESC'} LIMIT ?`,
    ).all(...params, limit) as unknown as TaskRow[]
    return rows.map(rowToTask)
  }

  countActiveTasks(conversationId?: string, sessionId?: string): number {
    const db = this.ensureDb()
    const row = db.prepare(`SELECT COUNT(*) AS cnt FROM collab_tasks WHERE status IN ('pending', 'running', 'waiting', 'paused') AND (? IS NULL OR (conversation_id = ? AND session_id IS ?))`)
      .get(conversationId || null, conversationId || null, sessionId ?? null) as { cnt: number } | undefined
    return Number(row?.cnt ?? 0)
  }

  countChainTasks(conversationId: string, chainId: string): number {
    const db = this.ensureDb()
    const row = db.prepare('SELECT COUNT(*) AS cnt FROM collab_tasks WHERE conversation_id = ? AND chain_id = ?').get(conversationId, chainId) as { cnt: number } | undefined
    return Number(row?.cnt ?? 0)
  }

  hasDeletedCancellation(conversationId: string, chainId: string): boolean {
    return !!this.ensureDb().prepare(
      'SELECT 1 FROM cancelled_task_chains WHERE conversation_id = ? AND chain_id = ?',
    ).get(conversationId, chainId)
  }

  claimAsync(id: string, runner: string, expires: number, phase?: CollabTaskRecord['reviewPhase']) {
    const now = Date.now()
    // Read the resume context from the same revision that granted this lease.
    const row = this.ensureDb().prepare(`
      UPDATE collab_tasks SET status = 'running', runner_id = ?, lease_expires_at_ms = ?,
        started_at_ms = COALESCE(started_at_ms, ?), updated_at_ms = ?, checkpoint = COALESCE(checkpoint, '')
      WHERE id = ? AND mode = 'async' AND status IN ('waiting', 'pending')
        AND review_phase IS ?
      RETURNING *
    `).get(runner, expires, now, now, id, phase ?? null) as unknown as
      (TaskRow & { guidance: string; checkpoint: string; submission_json: string | null }) | undefined
    if (!row) return
    return {
      task: rowToTask(row), guidance: row.guidance, checkpoint: row.checkpoint,
      submission: row.submission_json ? JSON.parse(row.submission_json) as ReviewSubmission : undefined,
    }
  }

  nextPending(agentId: string): CollabTaskRecord | undefined {
    const row = this.ensureDb().prepare(`
      SELECT ${TASK_PREVIEW} FROM collab_tasks WHERE mode='async' AND status='pending'
        AND CASE WHEN review_phase IS NULL THEN owner_id ELSE json_extract(acceptance_json,'$.reviewer.id') END = ?
      ORDER BY COALESCE(review_at_ms,created_at_ms), rowid LIMIT 1
    `).get(agentId) as TaskRow | undefined
    return row && rowToTask(row)
  }

  // Release the current lease in the same write that makes the next stage runnable.
  queueReview(id: string, runner: string, guidance: string, submission?: ReviewSubmission): boolean {
    const now = Date.now()
    return this.ensureDb().prepare(`
      UPDATE collab_tasks SET status='pending', runner_id=NULL, lease_expires_at_ms=NULL,
        review_phase=?, review_at_ms=?, submission_json=?, updated_at_ms=?
      WHERE id=? AND status='running' AND runner_id=? AND guidance=? AND lease_expires_at_ms>?
        AND review_phase IS NULL AND json_extract(acceptance_json,'$.reviewer.id') IS NOT NULL
    `).run(submission ? 'review' : 'plan', now, submission ? JSON.stringify(submission) : null,
      now, id, runner, guidance, now).changes === 1
  }

  askUser(task: CollabTaskRecord, runner: string, guidance: string, input: Pick<TaskQuestion, 'question' | 'options' | 'memoryRef'>, checkpoint?: string) {
    this.transaction(() => {
      const now = Date.now()
      const notice = this.pushInbox({
        kind: 'task_question', taskId: task.id, conversationId: task.conversationId, conversationName: task.conversationName,
        fromBotId: task.ownerId, fromBotName: task.ownerName, title: task.ownerName + ' 等待你的答复', body: input.question,
      })
      const question: TaskQuestion = { ...input, id: notice.id, askedAtMs: now }
      const result = this.ensureDb().prepare(`
        UPDATE collab_tasks SET status='paused', runner_id=NULL, lease_expires_at_ms=NULL,
          question_json=?, checkpoint=COALESCE(?,checkpoint), updated_at_ms=?
        WHERE id=? AND mode='async' AND status='running' AND runner_id=? AND guidance=? AND lease_expires_at_ms>?
          AND review_phase IS NULL AND inspect_only=0 AND question_json IS NULL
      `).run(JSON.stringify(question), checkpoint ?? null, now, task.id, runner, guidance, now)
      if (!result.changes) throw new CeteError('任务状态或补充要求已变化，请重新核对。', 'CETE_INVALID_ARGS')
    })
  }

  answerQuestion(id: string, conversationId: string, questionId: string, answer: string): boolean {
    let answered = false
    this.transaction(() => {
      const db = this.ensureDb()
      const now = Date.now()
      answered = db.prepare(`
        UPDATE collab_tasks SET status='pending', question_json=NULL, updated_at_ms=?,
          answers_json=json_insert(COALESCE(answers_json,'[]'),'$[#]',json_set(question_json,'$.answer',?,'$.answeredAtMs',?))
        WHERE id=? AND conversation_id=? AND mode='async' AND status='paused' AND json_extract(question_json,'$.id')=?
      `).run(now, answer, now, id, conversationId, questionId).changes === 1
      if (answered) db.prepare('UPDATE inbox_items SET read=1 WHERE id=? AND task_id=?').run(questionId, id)
    })
    return answered
  }

  markReady(id: string) {
    this.ensureDb().prepare("UPDATE collab_tasks SET status='pending' WHERE id=? AND status='waiting'").run(id)
  }

  enqueueResume(id: string, reviewAtMs?: number): boolean {
    return this.ensureDb().prepare(`
      UPDATE collab_tasks SET status = 'pending', pause_reason = NULL, updated_at_ms = ?
      WHERE id = ? AND mode = 'async' AND status = 'paused' AND question_json IS NULL
        AND (? IS NULL OR (review_phase='review' AND review_at_ms=? AND submission_json IS NOT NULL))
    `).run(Date.now(), id, reviewAtMs ?? null, reviewAtMs ?? null).changes === 1
  }

  ownsAsyncLease(id: string, runner: string): boolean {
    return !!this.ensureDb().prepare(`
      SELECT 1 FROM collab_tasks WHERE id = ? AND runner_id = ? AND status = 'running'
        AND mode = 'async' AND lease_expires_at_ms > ?
    `).get(id, runner, Date.now())
  }

  // A plan is part of the task lease, never a proposal from the worker.
  saveReviewPlan(id: string, runner: string, guidance: string, acceptance: TaskAcceptance): boolean {
    return this.ensureDb().prepare(`
      UPDATE collab_tasks SET acceptance_json = ?, updated_at_ms = ?, status='pending', runner_id=NULL,
        lease_expires_at_ms=NULL, review_phase=NULL, review_at_ms=NULL
      WHERE id = ? AND runner_id = ? AND status = 'running' AND review_phase='plan' AND lease_expires_at_ms > ?
        AND guidance = ? AND json_extract(acceptance_json, '$.plan') IS NULL
        AND json_extract(acceptance_json, '$.checks') IS NULL
    `).run(JSON.stringify(acceptance), Date.now(), id, runner, Date.now(), guidance).changes === 1
  }

  saveCheckpoint(id: string, runner: string, checkpoint: string): boolean {
    return this.ensureDb().prepare(`
      UPDATE collab_tasks SET checkpoint = ?
      WHERE id = ? AND runner_id = ? AND status = 'running' AND review_phase IS NULL AND lease_expires_at_ms > ?
    `).run(checkpoint, id, runner, Date.now()).changes === 1
  }

  pauseAsync(id: string, runner: string | undefined, checkpoint?: string, reason?: CollabTaskRecord['pauseReason'], expectedGuidance?: string, review?: ReviewEntry): boolean {
    const entry = review ? JSON.stringify(review) : null
    // Keep the sealed candidate during a manual pause or a lost verdict. A failed verification requires fresh evidence.
    const invalidate = reason && !review?.interrupted ? 'review_phase=NULL, review_at_ms=NULL, submission_json=NULL,' : ''
    return this.ensureDb().prepare(`
      UPDATE collab_tasks SET status = 'paused', runner_id = NULL, lease_expires_at_ms = NULL,
        acceptance_json = ${WITH_REVIEW}, ${invalidate}
        pause_reason = ?, checkpoint = COALESCE(?, NULLIF(checkpoint, ''), '暂停前尚无进度记录。'), updated_at_ms = ?
      WHERE id = ? AND mode = 'async' AND (status = 'running' OR (status='pending' AND review_phase IS NOT NULL AND ? IS NULL)) AND runner_id IS ?
        AND (? IS NULL OR (guidance = ? AND lease_expires_at_ms > ?))
    `).run(entry, entry,
      reason ?? null, checkpoint ?? null, Date.now(), id, reason ?? null, runner ?? null,
      expectedGuidance ?? null, expectedGuidance ?? null, Date.now()).changes === 1
  }

  enqueueGuidance(id: string, text: string): boolean {
    return this.ensureDb().prepare(`
      UPDATE collab_tasks SET guidance = guidance || ?, updated_at_ms = ?,
        pause_reason=CASE WHEN review_phase IS NULL THEN pause_reason END, ${INVALIDATE_REVIEW}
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

  getAcceptedArtifacts(taskId: string): Record<string, string> | undefined {
    const row = this.ensureDb().prepare(`
      SELECT payload, acceptance_json FROM accepted_artifacts
      JOIN collab_tasks ON collab_tasks.id = accepted_artifacts.task_id
      WHERE task_id = ? AND status = 'completed'
    `).get(taskId)
    if (!row) return undefined
    const artifacts = JSON.parse(String(row.payload))
    const expected = JSON.parse(String(row.acceptance_json)).manifest
    const actual = prepareDelivery({ ok: true, artifacts }).manifest
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      throw new CeteError('交付物校验失败，无法读取该版本。', 'CETE_RUN_FAILED')
    }
    return artifacts
  }

  // Reserve the attempt before running it. A new host must never reset the budget.
  reserveRework(id: string, runner: string, guidance: string, reason: string, review?: ReviewEntry): CollabTaskRecord | undefined {
    const now = Date.now()
    const entry = review ? JSON.stringify(review) : null
    const row = this.ensureDb().prepare(`
      UPDATE collab_tasks SET updated_at_ms = ?, ${review?.refreshDecisionIds?.length ? `
        status='pending', runner_id=NULL, lease_expires_at_ms=NULL, inspect_only=1,
        review_phase=NULL, review_at_ms=NULL, submission_json=NULL, checkpoint=NULL` : INVALIDATE_REVIEW},
        acceptance_json = json_insert(${WITH_REVIEW}, '$.reworks[#]', json_object('atMs', ?, 'reason', ?))
      WHERE id = ? AND status = 'running' AND runner_id = ? AND guidance = ?
        AND lease_expires_at_ms > ? AND verifier_id IS NOT NULL
        AND json_array_length(acceptance_json, '$.reworks') < json_extract(acceptance_json, '$.maxReworks')
      RETURNING *
    `).get(now, entry, entry, now, reason, id, runner, guidance, now) as unknown as TaskRow | undefined
    return row && rowToTask(row)
  }

  finishVerified(task: CollabTaskRecord, runner: string, guidance: string, text: string,
    delivery: ReturnType<typeof prepareDelivery>, review?: ReviewEntry, refs?: RecallEvidence['decisionRefs']): CollabTaskRecord | undefined {
    let completed: CollabTaskRecord | undefined
    this.transaction(() => {
      completed = this.commitResult(task.id, runner, guidance, text, undefined, task.verifierId, refs)
      if (!completed) return
      if (delivery.payload) {
        this.ensureDb().prepare('INSERT INTO accepted_artifacts(task_id, payload) VALUES (?, ?)').run(task.id, delivery.payload)
      }
      if (completed.acceptance || delivery.payload || delivery.evidence) {
        const state = completed.acceptance ?? { criteria: [], maxReworks: 0, reworks: [] }
        if (review) state.reviews = [...(state.reviews ?? []), review]
        completed.acceptance = { ...state, evidence: delivery.evidence, manifest: delivery.manifest }
        this.ensureDb().prepare('UPDATE collab_tasks SET acceptance_json = ? WHERE id = ?')
          .run(JSON.stringify(completed.acceptance), task.id)
      }
    })
    return completed
  }

  finishAsync(id: string, runner: string, guidance: string, text: string, failure?: 'timeout' | 'error', refs?: RecallEvidence['decisionRefs']) {
    return this.commitResult(id, runner, guidance, text, failure, undefined, refs)
  }

  private commitResult(id: string, runner: string, guidance: string, text: string, failure?: 'timeout' | 'error', verifiedBy?: string, refs?: RecallEvidence['decisionRefs']): CollabTaskRecord | undefined {
    const now = Date.now()
    // A concurrent instruction invalidates a successful result until the worker consumes it.
    const row = this.ensureDb().prepare(`
      UPDATE collab_tasks SET status = ?, termination_reason = ?, result = ?, error = ?,
        decision_refs_json = ?,
        completed_at_ms = ?, updated_at_ms = ?, lease_expires_at_ms = NULL, checkpoint = NULL,
        submission_json=NULL, review_phase=NULL, review_at_ms=NULL
      WHERE id = ? AND runner_id = ? AND status = 'running' AND lease_expires_at_ms > ?
        AND (? OR (guidance = ? AND verifier_id IS ?
          AND (json_extract(acceptance_json, '$.firstLineChoices') IS NULL
            OR ? IN (SELECT value FROM json_each(acceptance_json, '$.firstLineChoices')))))
      RETURNING *
    `).get(failure ? 'failed' : 'completed', failure ?? 'completed',
      failure ? null : text, failure ? text.slice(0, 2000) : null,
      refs?.length ? JSON.stringify([...new Map(refs.map(ref => [ref.id, ref])).values()]) : null,
      now, now, id, runner, now, failure ? 1 : 0, guidance, verifiedBy ?? null, resultHeading(text)) as unknown as TaskRow | undefined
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
      WHERE id = ? AND runner_id = ? AND mode = 'async' AND status = 'running' AND lease_expires_at_ms > ?
    `).run(leaseExpiresAtMs, now, id, runnerId, now)
    return Number(res.changes ?? 0) > 0
  }

  markCompleted(id: string, result: string, refs?: RecallEvidence['decisionRefs']): CollabTaskRecord | undefined {
    const db = this.ensureDb()
    const now = Date.now()
    const content = String(result ?? '')
    db.prepare(`
      UPDATE collab_tasks
      SET status = 'completed', termination_reason = 'completed', result = ?, decision_refs_json = ?, error = NULL, completed_at_ms = ?, updated_at_ms = ?
      WHERE id = ? AND verifier_id IS NULL AND json_extract(acceptance_json, '$.firstLineChoices') IS NULL AND status IN ('pending', 'running', 'waiting')
    `).run(content, refs?.length ? JSON.stringify(refs) : null, now, now, id)
    return this.getTask(id)
  }

  // Do not overwrite another host's successful claim after inspecting a waiting task.
  failWaiting(id: string, error: string): CollabTaskRecord | undefined {
    const now = Date.now()
    const row = this.ensureDb().prepare(`
      UPDATE collab_tasks SET status = 'failed', termination_reason = 'error', error = ?,
        review_phase=NULL, review_at_ms=NULL, submission_json=NULL,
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
      SET status = 'failed', termination_reason = ?, error = ?, completed_at_ms = ?, updated_at_ms = ?,
        review_phase=NULL, review_at_ms=NULL, submission_json=NULL
      WHERE id = ? AND status IN ('pending', 'running', 'waiting')
    `).run(reason, clipped, now, now, id)
    return this.getTask(id)
  }

  markCancelled(id: string, error?: string): CollabTaskRecord | undefined {
    let task: CollabTaskRecord | undefined
    this.transaction(() => { task = this.cancelInTransaction(id, error) })
    return task
  }

  cancelInTransaction(id: string, error?: string): CollabTaskRecord | undefined {
    const db = this.ensureDb()
    const now = Date.now()
    const clipped = error ? String(error).trim().slice(0, 2000) : null
    const row = db.prepare(`
        UPDATE collab_tasks
        SET status = 'cancelled', termination_reason = 'user_cancelled', checkpoint = NULL, error = COALESCE(?, error), completed_at_ms = ?, updated_at_ms = ?,
          submission_json=NULL, review_phase=NULL, review_at_ms=NULL, question_json=NULL
        WHERE id = ? AND status IN ('pending', 'running', 'waiting', 'paused')
        RETURNING *
      `).get(clipped, now, now, id) as unknown as TaskRow | undefined
    if (row) db.prepare("UPDATE inbox_items SET read=1 WHERE task_id=? AND kind='task_question' AND read=0").run(id)
    return row && rowToTask(row)
  }

  appendObjectiveNote(id: string, note: string): CollabTaskRecord | undefined {
    // Append atomically so concurrently completed dependencies cannot overwrite one another.
    const row = this.ensureDb().prepare(`
      UPDATE collab_tasks SET objective = objective || ?, updated_at_ms = ?
      WHERE id = ? AND status = 'waiting' RETURNING *
    `).get('\n\n' + note.trim(), Date.now(), id) as unknown as TaskRow | undefined
    return row && rowToTask(row)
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
    const paused: CollabTaskRecord[] = []
    const interruptedIds: string[] = []
    const cascadedIds: string[] = []
    for (const row of stale) {
      // Only read-only review stages are safe to reclaim without user confirmation.
      if (row.review_phase) {
        db.prepare(`UPDATE collab_tasks SET status='pending', runner_id=NULL, lease_expires_at_ms=NULL
          WHERE id=? AND status='running' AND runner_id IS ? AND review_phase IS NOT NULL
          AND (lease_expires_at_ms IS NULL OR lease_expires_at_ms<=?)`).run(row.id, row.runner_id, nowMs)
        continue
      }
      // Legacy runs without checkpoint support retain the original failure semantics.
      if (row.checkpoint !== null) {
        const recovered = db.prepare(`
          UPDATE collab_tasks SET status = 'paused', runner_id = NULL, lease_expires_at_ms = NULL,
            pause_reason = 'interrupted', checkpoint = COALESCE(NULLIF(checkpoint, ''), '中断前尚无进度记录。'), updated_at_ms = ?
          WHERE id = ? AND status = 'running' AND runner_id IS ?
            AND (lease_expires_at_ms IS NULL OR lease_expires_at_ms <= ?)
          RETURNING *
        `).get(nowMs, row.id, row.runner_id, nowMs) as unknown as TaskRow | undefined
        if (recovered) paused.push(rowToTask(recovered))
        continue
      }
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
        `SELECT ${TASK_PREVIEW} FROM collab_tasks WHERE status IN ('pending','waiting') AND mode = 'async' ORDER BY COALESCE(review_at_ms,created_at_ms), rowid`,
      ).all() as unknown as TaskRow[]
      for (const row of waiting) {
        const task = rowToTask(row)
        const check = this.evaluateDependencies(task)
        if (check.ready) ready.set(task.id, task)
        if (check.blockers && this.failWaiting(task.id, `前置依赖任务已中断或未完成：${check.blockers}`)) {
          cascadedIds.push(task.id)
          changed = true
        }
      }
    }
    return { paused, interruptedIds, cascadedIds, ready: [...ready.values()] }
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

  evaluateDependencies({ conversationId, sessionId, dependsOnTaskIds: ids }: Pick<CollabTaskRecord, 'conversationId' | 'sessionId' | 'dependsOnTaskIds'>) {
    const failedDeps: CollabTaskRecord[] = []
    const missingDepIds: string[] = []
    let chainId: string | undefined
    let ready = true
    // One snapshot in caller order. Only failed tasks need a full record for diagnostics.
    if (ids?.length) {
      this.dependencyQuery ??= this.ensureDb().prepare(`
        SELECT dep.value AS requested, t.status AS state, t.chain_id AS parent_chain, failure.*
        FROM json_each(?) dep
        LEFT JOIN collab_tasks t ON t.id = dep.value AND t.conversation_id = ? AND t.session_id IS ?
        LEFT JOIN collab_tasks failure ON failure.id = t.id AND t.status IN ('failed','cancelled')
        ORDER BY dep.key
      `)
      const rows = this.dependencyQuery.all(JSON.stringify(ids), conversationId, sessionId ?? null) as unknown as Array<
        TaskRow & { requested: string; state: CollabTaskStatus | null; parent_chain: string | null }
      >
      for (const row of rows) {
        if (row.state !== 'completed') ready = false
        if (!row.state) missingDepIds.push(row.requested)
        else if (row.id) failedDeps.push(rowToTask(row))
        else chainId ??= row.parent_chain ?? undefined
      }
    }
    const blockers = [
      ...failedDeps.map(d => `${d.id}(@${d.ownerName}:${d.status})`),
      ...missingDepIds.map(id => `${id}(当前会话中不存在)`),
    ].join(', ')
    return { ready, failedDeps, missingDepIds, chainId, blockers }
  }

  deleteTask(id: string): boolean {
    const db = this.ensureDb()
    const res = db.prepare(`
      DELETE FROM collab_tasks
      WHERE id = ? AND status IN ('completed','failed','cancelled')
      AND NOT EXISTS (
        SELECT 1 FROM collab_tasks AS downstream
        WHERE downstream.status IN ('pending','waiting','running','paused')
          AND (downstream.parent_task_id = ? OR ? IN (SELECT value FROM json_each(downstream.depends_on_json)))
      )
    `).run(id, id, id)
    if (!res.changes && db.prepare(`
      SELECT 1 FROM collab_tasks WHERE id = ? AND status IN ('completed','failed','cancelled')
    `).get(id)) {
      throw new CeteError('该任务仍有未结束的下游依赖，暂时无法删除。', 'CETE_RUN_ACTIVE')
    }
    return Number(res.changes ?? 0) > 0
  }

  deferNotice(input: PushInboxInput): void {
    if (!input.taskId || input.kind === 'note') return
    this.ensureDb().prepare(`
      INSERT OR IGNORE INTO pending_task_notices (task_id, kind, payload) VALUES (?, ?, ?)
    `).run(input.taskId, input.kind, JSON.stringify(input))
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
          let input: PushInboxInput | undefined
          try {
            input = JSON.parse(String(row.payload)) as PushInboxInput
          } catch (parseErr) {
            console.warn(`[cete] discarding malformed pending task notice ${item.task_id}/${item.kind}:`, parseErr)
          }
          if (input) {
            const delivered = db.prepare('SELECT 1 FROM inbox_items WHERE task_id = ? AND kind = ?').get(item.task_id, item.kind)
            if (!delivered && this.getTask(item.task_id)) this.pushInbox(input)
          }
        }
        db.exec('COMMIT')
      } catch (error) {
        try { db.exec('ROLLBACK') } catch {}
        console.warn(`[cete] retryNotices failed for ${item.task_id}/${item.kind}:`, error)
      }
    }
  }

  pushInbox(input: PushInboxInput): InboxItemRecord {
    const db = this.ensureDb()
    const now = Date.now()
    const id = `inb-${randomUUID().slice(0, 10)}`
    const recipientId = (input.recipientId || 'user').trim()
    const title = String(input.title || '任务更新').trim().slice(0, 200)
    const body = String(input.body ?? '')
    db.prepare(`
      INSERT INTO inbox_items (
        id, recipient_id, from_bot_id, from_bot_name,
        conversation_id, session_id, conversation_name, task_id,
        kind, title, body, read, created_at_ms
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
    `).run(
      id,
      recipientId,
      input.fromBotId ?? null,
      input.fromBotName ?? null,
      input.conversationId ?? null,
      input.sessionId ?? (input.taskId ? this.getTask(input.taskId, true)?.sessionId : undefined) ?? null,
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
      `SELECT ${filter.preview ? INBOX_PREVIEW : '*'} FROM inbox_items ${where} ORDER BY created_at_ms DESC LIMIT ?`,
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
