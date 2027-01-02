import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import type { DatabaseSync, StatementSync } from 'node:sqlite'
import type { CollabTaskRecord, CollabTaskStatus, TaskActivity, TaskIssue, TaskTextField, TaskTextPage } from '@cete/contracts/types.ts'
import { CeteError } from '../errors.ts'
import { redactSecrets } from '@cete/contracts/secret-patterns.ts'
import type { RecallEvidence } from '../memory/learning/evidence.ts'
import { canRequestDecision } from './decisions.ts'
import { TaskInbox } from './inbox.ts'
import { MAX_TASKS_PER_CHAIN, summaryRequests } from './lifecycle.ts'
import {
  PAGE, parseStringArray, PREVIEW, rowToTask, TASK_PREVIEW, taskPreview,
  type CreateCollabTaskInput, type ListCollabTasksFilter, type TaskRow,
} from './records.ts'
import { TaskRuns } from './runs.ts'
import { installTaskSchema } from './schema.ts'

const require = createRequire(import.meta.url)
const PUBLIC_TASK = "mode<>'sync' AND task_kind<>'studio' AND post_result=1"

// Studio stages pass material through their snapshot. Consultations return to their caller.
const DEPENDENCY_JOIN = `LEFT JOIN collab_tasks AS upstream
  ON upstream.id = dep.value AND upstream.conversation_id = ? AND upstream.session_id IS ?
  AND upstream.mode <> 'sync' AND upstream.task_kind <> 'studio'`

export class CeteTaskInboxService {
  private db: DatabaseSync | null = null
  private dependencyQuery?: StatementSync
  private readonly dbPath: string
  readonly inbox = new TaskInbox(() => this.ensureDb(), this)
  readonly runs = new TaskRuns(() => this.ensureDb(), this)

  private readonly dataDir: string
  private readonly revisions?: (room: string, refs: NonNullable<RecallEvidence['decisionRefs']>) => string[] | undefined

  constructor(dataDir: string,
    revisions?: (room: string, refs: NonNullable<RecallEvidence['decisionRefs']>) => string[] | undefined,
  ) {
    this.dataDir = dataDir
    this.revisions = revisions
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
    try {
      installTaskSchema(db)
      // A model can choose any offset. Redact the field before slicing or searching,
      // without changing the original text or offsets used by the user's downloads.
      db.function('model_text', { deterministic: true, directOnly: true }, value =>
        typeof value === 'string' ? redactSecrets(value) : null)
    } catch (error) {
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

  transaction<T>(write: () => T): T {
    const db = this.ensureDb()
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = write()
      db.exec('COMMIT')
      return result
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }

  createTask(input: CreateCollabTaskInput): CollabTaskRecord {
    // Check capacity under the same writer lock as the insert, including when
    // another host is recovering a report or a room dispatches several tasks.
    if (input.chainId && !this.ensureDb().isTransaction) return this.transaction(() => this.insertTask(input))
    return this.insertTask(input)
  }

  private insertTask(input: CreateCollabTaskInput): CollabTaskRecord {
    const objective = String(input.objective || '')
    if (!objective.trim()) {
      throw new CeteError('Task objective cannot be empty.', 'CETE_INVALID_ARGS')
    }
    const db = this.ensureDb()
    const now = Date.now()
    const id = input.wakeKey ?? `task-${randomUUID().slice(0, 10)}`
    const mode = input.mode === 'public' ? 'public' : input.mode === 'sync' ? 'sync' : 'async'
    if (input.chainId && mode === 'async') this.checkCapacity(input, id)
    const deps = [...new Set((input.dependsOnTaskIds ?? []).map(s => String(s || '').trim()).filter(Boolean))]
    const status = input.initialStatus ?? (deps.length > 0 ? 'waiting' : 'pending')
    const hopCount = typeof input.hopCount === 'number' && Number.isFinite(input.hopCount) ? Math.max(0, Math.floor(input.hopCount)) : 0
    const timeoutSec = typeof input.timeoutSec === 'number' && Number.isFinite(input.timeoutSec) && input.timeoutSec > 0
      ? Math.round(input.timeoutSec)
      : null
    const inserted = db.prepare(`
      INSERT INTO collab_tasks (
        id, request_message_id, parent_task_id, chain_id, conversation_id, session_id, conversation_name,
        requester_id, requester_name, owner_id, owner_name,
        objective, mode, status, depends_on_json,
        notify_bot_id, notify_bot_name, hop_count, timeout_sec,
        runner_id, lease_expires_at_ms, post_result, verifier_id, inspect_only, acceptance_json,
        created_at_ms, updated_at_ms, task_kind, studio_phase, decision_question, decision_for_json, no_shell
      )
      SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
      WHERE NOT EXISTS (
        SELECT 1 FROM json_each(?) AS dep
        ${DEPENDENCY_JOIN}
        WHERE upstream.id IS NULL
      ) ON CONFLICT(id) DO NOTHING
    `).run(
      id,
      input.requestMessageId ?? null,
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
      input.kind ?? 'work',
      input.studioPhase ?? null,
      input.decision ?? null,
      input.decisionFor ? JSON.stringify(input.decisionFor) : null,
      input.noShell ? 1 : 0,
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

  getTask(id: string, preview: boolean | 'model' = false, resultLimit = PREVIEW): CollabTaskRecord | undefined {
    const db = this.ensureDb()
    const size = Number.isSafeInteger(resultLimit) ? Math.min(PAGE, Math.max(PREVIEW, resultLimit)) : PREVIEW
    const columns = taskPreview(size, preview === 'model')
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
  readText(id: string, scope: string, field: TaskTextField, offset: number, mode: boolean | 'model' = false, pageSize = PAGE): TaskTextPage {
    if (!Number.isSafeInteger(pageSize) || !Number.isSafeInteger(offset) || offset < 0 || offset > 0x7fffffff || !['body', 'objective', 'result'].includes(field)) {
      throw new CeteError('Invalid text field or offset.', 'CETE_INVALID_ARGS')
    }
    const source = field === 'body' ? 'inbox_items WHERE recipient_id' : 'collab_tasks WHERE conversation_id'
    const size = Math.max(1, Math.min(PAGE, pageSize))
    const column = mode === 'model' ? `model_text(${field})` : field
    const projection = mode === true ? field : `substr(${column}, ${offset + 1}, ${size + 1})`
    const row = this.ensureDb().prepare(`SELECT ${projection} AS content FROM ${source} = ? AND id = ?`).get(scope, id)
    if (typeof row?.content !== 'string') throw new CeteError('Content not found.', 'CETE_NOT_FOUND')
    if (mode === true) return { text: row.content }
    const chars = Array.from(row.content)
    return chars.length > size ? { text: chars.slice(0, size).join(''), nextOffset: offset + size } : { text: row.content }
  }

  // Literal search uses the same scoped rows and Unicode offsets as model pages.
  findText(id: string, scope: string, field: 'objective' | 'result', offset: number, query: unknown) {
    if ((field !== 'objective' && field !== 'result') || typeof query !== 'string' ||
        !query.trim() || query.length > 200 || query.includes('\0') ||
        !Number.isSafeInteger(offset) || offset < 0 || offset >= 0x7fffffff) {
      throw new CeteError('Invalid text search.', 'CETE_INVALID_ARGS')
    }
    const row = this.ensureDb().prepare(`
      WITH source AS MATERIALIZED (
        SELECT model_text(${field}) AS content
        FROM collab_tasks WHERE id = ? AND conversation_id = ? AND ${field} IS NOT NULL
      ), hit AS (
        SELECT content, instr(substr(content, ? + 1), ?) AS pos FROM source
      )
      SELECT pos, CASE WHEN pos > 0 THEN substr(content, max(1, ? + pos - 160), 900) END AS excerpt FROM hit
    `).get(id, scope, offset, query, offset)
    if (!row) throw new CeteError('Content not found.', 'CETE_NOT_FOUND')
    if (!row.pos) return { found: false }
    const matchOffset = offset + Number(row.pos) - 1
    return { found: true, matchOffset, startOffset: Math.max(0, matchOffset - 160), text: row.excerpt, nextOffset: matchOffset + 1 }
  }

  // Scan only active task metadata. Never read private submissions or invoke an agent.
  attention(rooms: ReadonlyMap<string, ReadonlySet<string>>, now = Date.now()) {
    const rows = this.ensureDb().prepare(`
      SELECT id, conversation_id, session_id, owner_id, owner_name, substr(objective,1,120) AS objective,
        status, pause_reason, review_phase, review_at_ms, updated_at_ms, depends_on_json, task_kind, decision_for_json, needs_decision,
        question_json IS NOT NULL AS question, json_extract(acceptance_json,'$.reviewer.id') AS reviewer
      FROM collab_tasks WHERE mode='async' AND status IN ('pending','running','waiting','paused')
      ORDER BY created_at_ms, rowid`).all() as unknown as (Pick<TaskRow,
        'id' | 'conversation_id' | 'session_id' | 'owner_id' | 'owner_name' | 'objective' | 'status' | 'pause_reason' |
        'review_phase' | 'review_at_ms' | 'updated_at_ms' | 'depends_on_json' | 'task_kind' | 'decision_for_json' | 'needs_decision'> &
        { question: number; reviewer: string | null })[]
    const issues = new Map<string, TaskIssue>()
    const activity: TaskActivity[] = []
    for (const row of rows) {
      const identity = { taskId: row.id, conversationId: row.conversation_id, ...(row.session_id && { sessionId: row.session_id }) }
      activity.push({
        ...identity, ownerId: (row.review_phase && row.reviewer) || row.owner_id,
        status: row.status as TaskActivity['status'], reviewPhase: row.review_phase ?? undefined,
        dependsOnTaskIds: row.status === 'waiting' ? parseStringArray(row.depends_on_json) : undefined,
      })
      const members = rooms.get(row.conversation_id)
      if (!members) continue
      const minutes = Math.max(0, Math.floor((now - (row.review_at_ms ?? row.updated_at_ms)) / 60000))
      let reason: TaskIssue['reason'] | undefined
      if (!members.has(row.owner_id) || (row.reviewer && !members.has(row.reviewer))) reason = 'missing'
      else if (row.question) reason = 'answer'
      else if (row.status === 'paused') {
        if (row.pause_reason === 'verification' && row.review_phase === 'review' && row.needs_decision !== 'evidence') reason = 'review_interrupted'
        else if (row.pause_reason === 'verification' || row.pause_reason === 'file_conflict' || row.pause_reason === 'interrupted') reason = row.pause_reason
      } else if (row.status === 'pending' && row.review_phase && minutes >= 30) reason = row.review_phase
      if (reason) issues.set(row.id, {
        ...identity, ownerId: row.owner_id, ownerName: row.owner_name,
        ...(row.task_kind !== 'work' && { kind: row.task_kind }),
        ...(row.needs_decision && { needsDecision: row.needs_decision }),
        ...(row.decision_for_json && { decisionFor: JSON.parse(row.decision_for_json) }),
        objective: row.objective.split('\n')[0]!, reason, minutes, blocked: 0,
      })
    }
    for (const task of activity) {
      for (const id of task.dependsOnTaskIds ?? []) {
        const issue = issues.get(id)
        if (issue?.conversationId === task.conversationId && issue.sessionId === task.sessionId) issue.blocked++
      }
    }
    const tasks = [...issues.values()].sort((a, b) => Number(b.reason === 'answer') - Number(a.reason === 'answer')
      || b.blocked - a.blocked || b.minutes - a.minutes)
    return { tasks, activity }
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
    if (filter.mode) {
      clauses.push('mode = ?')
      params.push(filter.mode)
    }
    if (filter.taskId) {
      clauses.push('id = ?')
      params.push(filter.taskId)
    }
    if (filter.publicOnly) clauses.push(PUBLIC_TASK)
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
      `SELECT ${filter.preview ? taskPreview(PREVIEW, filter.preview === 'model') : '*'} FROM collab_tasks ${where} ORDER BY ${filter.results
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

  private checkCapacity(input: CreateCollabTaskInput, id: string) {
    const stages = this.ensureDb().prepare(`
      SELECT id, owner_id AS ownerId, notify_bot_id AS notifyBotId FROM collab_tasks
      WHERE conversation_id = ? AND session_id IS ? AND chain_id = ? AND mode = 'async'
    `).all(input.conversationId, input.sessionId ?? null, input.chainId!) as { id: string; ownerId: string; notifyBotId?: string | null }[]
    if (stages.some(s => s.id === id)) return
    if (stages.length >= MAX_TASKS_PER_CHAIN) {
      throw new CeteError(`当前交付链 ${input.chainId} 已达到累计任务数上限（${MAX_TASKS_PER_CHAIN} 个），已阻止继续自动派发。`, 'CETE_INVALID_ARGS')
    }
    if (input.kind === 'decision' && !input.decisionFor) return
    stages.push({ id, ownerId: input.ownerId, notifyBotId: input.notifyBotId })
    if (stages.length + summaryRequests(stages).length > MAX_TASKS_PER_CHAIN) {
      throw new CeteError('已为交付汇总保留剩余任务名额，请先收尾。', 'CETE_INVALID_ARGS')
    }
  }

  hasPublicTasks(conversationId: string, sessionId?: string) {
    return !!this.ensureDb().prepare(`
      SELECT 1 FROM collab_tasks WHERE conversation_id=? AND session_id IS ?
        AND ${PUBLIC_TASK} LIMIT 1
    `).get(conversationId, sessionId ?? null)
  }

  activeLead(conversationId: string, sessionId: string | undefined, requestMessageId: string) {
    const leads = this.ensureDb().prepare(`
      SELECT DISTINCT r.lead_id FROM collab_runs r JOIN collab_tasks t
        ON t.chain_id=r.chain_id AND t.conversation_id=r.conversation_id AND coalesce(t.session_id,'')=r.session_id
      WHERE r.conversation_id=? AND r.session_id=? AND r.request_message_id=? AND r.lead_id IS NOT NULL
        AND t.mode='async' AND t.status IN ('pending','running','waiting','paused') LIMIT 2
    `).all(conversationId, sessionId ?? '', requestMessageId)
    return leads.length === 1 ? String(leads[0]!.lead_id) : undefined
  }

  cancelledRun(task: CollabTaskRecord): boolean {
    return !!task.chainId && !!this.ensureDb().prepare(
      'SELECT 1 FROM collab_runs WHERE conversation_id=? AND session_id=? AND chain_id=? AND cancelled',
    ).get(task.conversationId, task.sessionId ?? '', task.chainId)
  }

  pendingSummaries(): CollabTaskRecord[] {
    const rows = this.ensureDb().prepare('SELECT pending_task_id AS task_id FROM collab_runs WHERE pending_task_id IS NOT NULL').all()
    return rows.flatMap(row => this.getTask(String(row.task_id), true) ?? [])
  }

  // Commit the summary task and removal of its wake-up together. The caller
  // starts the model only after commit, under the normal task lease.
  consumeSummary(task: CollabTaskRecord, enqueue: () => CollabTaskRecord | undefined) {
    if (!task.chainId) return enqueue()
    const db = this.ensureDb()
    const scope = [task.conversationId, task.sessionId ?? '', task.chainId]
    const where = 'WHERE conversation_id=? AND session_id=? AND chain_id=? AND pending_task_id IS NOT NULL'
    if (!db.prepare('SELECT 1 FROM collab_runs ' + where).get(...scope)) return
    let result: CollabTaskRecord | undefined
    this.transaction(() => {
      if (db.prepare('UPDATE collab_runs SET pending_task_id=NULL ' + where).run(...scope).changes) result = enqueue()
    })
    return result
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
        SET status = 'cancelled', needs_decision=NULL, termination_reason = 'user_cancelled', checkpoint = NULL, error = COALESCE(?, error), completed_at_ms = ?, updated_at_ms = ?,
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
        const askRequester = row.inspect_only && canRequestDecision(rowToTask(row))
        const recovered = db.prepare(`
          UPDATE collab_tasks SET status = 'paused', runner_id = NULL, lease_expires_at_ms = NULL,
            needs_decision = ?, pause_reason = 'interrupted', checkpoint = COALESCE(NULLIF(checkpoint, ''), '中断前尚无进度记录。'), updated_at_ms = ?
          WHERE id = ? AND status = 'running' AND runner_id IS ?
            AND (lease_expires_at_ms IS NULL OR lease_expires_at_ms <= ?)
          RETURNING *
        `).get(askRequester ? 'retry' : null, nowMs, row.id, row.runner_id, nowMs) as unknown as TaskRow | undefined
        if (recovered) paused.push(rowToTask(recovered))
        continue
      }
      const updated = db.prepare(`
        UPDATE collab_tasks SET status = 'failed', termination_reason = 'error',
          error = '应用重启或租约过期，后台任务已中断', completed_at_ms = ?, updated_at_ms = ?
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
      `SELECT * FROM collab_tasks
       WHERE conversation_id = ? AND COALESCE(session_id, '') = ? AND status = 'waiting'
         AND EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(depends_on_json) THEN depends_on_json END) WHERE value = ?)
       ORDER BY created_at_ms ASC`,
    ).all(upstream.conversationId, upstream.sessionId ?? '', upstream.id) as unknown as TaskRow[]
    return rows.map(rowToTask)
  }

  evaluateDependencies({ conversationId, sessionId, dependsOnTaskIds: ids }: Pick<CollabTaskRecord, 'conversationId' | 'sessionId' | 'dependsOnTaskIds'>) {
    const failedDeps: CollabTaskRecord[] = []
    const missingDepIds: string[] = []
    let chainId: string | undefined
    let ready = true
    // One snapshot in caller order. Only failed tasks need a full record for diagnostics.
    if (ids?.length) {
      this.dependencyQuery ??= this.ensureDb().prepare(`
        SELECT dep.value AS requested, upstream.status AS state, upstream.chain_id AS parent_chain, failure.*
        FROM json_each(?) dep
        ${DEPENDENCY_JOIN}
        LEFT JOIN collab_tasks failure ON failure.id = upstream.id AND upstream.status IN ('failed','cancelled')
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

}
