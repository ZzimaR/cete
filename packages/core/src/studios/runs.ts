import { randomUUID } from 'node:crypto'
import type { StudioRun, StudioSnapshot } from '@cete/contracts/studios.ts'
import type { CollabTaskRecord } from '@cete/contracts/types.ts'
import type { CeteRuntime } from '../engine.ts'
import { CeteError } from '../errors.ts'
import { reportTaskError } from '../tasks/lifecycle.ts'
import { checkReportLength, studioText, requireStudio, validateReportLimit } from './report.ts'
import { studioSteps } from './templates.ts'
import { acceptedResults, exhausted, haltStudio, nextStudioStage, rejectCandidate, stageResult } from './stages.ts'

type Scope = Pick<StudioRun, 'conversationId' | 'sessionId'>
type Control = Scope & { id: string; action: 'pause' | 'resume' | 'cancel'; guidance?: string; reportLimit?: StudioRun['reportLimit'] }

// Older goals recorded the template only in the evidence snapshot. Never return the evidence in a list.
const selectRuns = `SELECT g.data, coalesce(json_extract(g.data, '$.studio'), json_extract(s.data, '$.template')) AS studio
  FROM goal_runs g JOIN studio_inputs s ON s.goal_id = g.id`

function readRun(row: Record<string, unknown>) {
  const run = JSON.parse(String(row.data)) as StudioRun
  if (row.studio === 'research' || row.studio === 'analysis') run.studio = row.studio
  return run
}

/** API and storage for read-only, reviewed reports. BackgroundTasks drives both new and legacy stages. */
export class StudioRuns {
  private readonly deadlines = new Map<string, { at: number; timer: ReturnType<typeof setTimeout> }>()
  private get tasks() { return this.runtime.tasks }
  private get db() { return this.tasks.database }
  private get store() { return this.runtime.getStore() }

  private runtime: CeteRuntime
  private stop: (id: string) => void
  private start: (task: CollabTaskRecord) => void

  constructor(runtime: CeteRuntime, stop: (id: string) => void, start: (task: CollabTaskRecord) => void) {
    this.runtime = runtime
    this.stop = stop
    this.start = start
    this.db.exec(`CREATE TABLE IF NOT EXISTS goal_runs (
      id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL, session_id TEXT, status TEXT NOT NULL,
      updated_at_ms INTEGER NOT NULL, data TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS studio_inputs (goal_id TEXT PRIMARY KEY REFERENCES goal_runs(id) ON DELETE CASCADE, data TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS goals_active ON goal_runs(status);
    CREATE INDEX IF NOT EXISTS goals_room ON goal_runs(conversation_id, session_id, updated_at_ms);`)
  }

  private scope(input: Scope, write = false) {
    requireStudio(typeof input.conversationId === 'string' && input.conversationId.trim() &&
      (input.sessionId === undefined || (typeof input.sessionId === 'string' && input.sessionId.trim())), '无效的群聊或会话。')
    const room = this.store.getBot(input.conversationId)
    requireStudio(room?.kind === 'room' && room.id === input.conversationId, '需要有效的群聊。')
    return { room, sessionId: this.store.resolveSessionId(room.id, input.sessionId, write) }
  }

  private load(id: string) {
    requireStudio(typeof id === 'string' && id, '缺少目标 ID。')
    const row = this.db.prepare(selectRuns + ' WHERE g.id=?').get(id)
    return row && readRun(row)
  }

  private scoped(input: Scope & { id: string }, write = false) {
    const { room, sessionId } = this.scope(input, write)
    const g = this.load(input.id)
    if (!g || g.conversationId !== room.id || g.sessionId !== sessionId) throw new CeteError('找不到该目标。', 'CETE_NOT_FOUND')
    return g
  }

  get(input: Scope & { id: string }) {
    const g = this.scoped(input)
    if (g.status !== 'completed') return g
    return { ...g, result: this.studioResults(g).at(-1) }
  }

  list(input: Scope) {
    const { room, sessionId } = this.scope(input)
    return this.db.prepare(selectRuns + ` WHERE conversation_id=? AND session_id IS ?
      ORDER BY updated_at_ms DESC LIMIT 50`).all(room.id, sessionId ?? null).map(readRun)
  }

  private snapshot(id: string) {
    const row = this.db.prepare('SELECT data FROM studio_inputs WHERE goal_id=?').get(id)
    return row && JSON.parse(String(row.data)) as StudioSnapshot
  }

  delivery(input: Scope & { id: string }) {
    const g = this.scoped(input)
    const snapshot = this.snapshot(g.id)
    requireStudio(snapshot && g.studio === snapshot.template && g.status === 'completed', '尚无已完成的工作室交付。')
    return { g, snapshot, results: this.studioResults(g) }
  }

  private studioResults(g: StudioRun) {
    const results = acceptedResults(this.tasks, g)
    requireStudio(results && results.length === g.steps.length, '成果或复核记录已失效。')
    return results
  }

  create(input: Scope & Pick<StudioRun, 'objective' | 'maxTurns' | 'maxReworks' | 'timeoutSec' | 'reportLimit'>, studio: StudioSnapshot) {
    const { room, sessionId } = this.scope(input, true)
    const members = room.memberIds
    const steps = studioSteps(studio.template, members)
    requireStudio(steps.every(step => step.ownerId && step.reviewerId && step.ownerId !== step.reviewerId), '需由群内另一位成员复核。')
    const { objective, maxTurns, maxReworks, timeoutSec } = input
    const now = Date.now()
    const g: StudioRun = {
      id: 'studio-' + randomUUID(), conversationId: room.id, sessionId, members, steps, studio: studio.template,
      objective, reportLimit: input.reportLimit, status: 'running', phase: 'work', index: 0,
      accepted: [], attempts: [], maxTurns, maxReworks, reworks: 0, recoveries: 0,
      createdAtMs: now, updatedAtMs: now, timeoutSec, deadlineMs: now + timeoutSec * 1000,
    }
    this.change(() => g, studio)
    return g
  }

  control(input: Control) {
    requireStudio(['pause', 'resume', 'cancel'].includes(input.action), '未知目标操作。')
    return this.change(() => {
      const g = this.scoped(input, true)
      requireStudio(g.status === 'running' || g.status === 'paused', '目标已结束。')
      if (input.action === 'resume') {
        requireStudio(g.status === 'paused', '目标正在运行。')
        requireStudio(!exhausted(g), '已用尽轮次，请创建新目标。')
        if (input.reportLimit !== undefined) g.reportLimit = validateReportLimit(input.reportLimit)
        if (input.guidance !== undefined) g.guidance = input.guidance === '' ? undefined : studioText(input.guidance, 1200)
        const candidate = g.candidateId && stageResult(this.tasks, g, g.candidateId)
        const why = candidate && checkReportLength(g, candidate)
        if (why) {
          // A review may have finished just before pause, under the old guidance.
          if (g.currentTaskId) {
            g.attempts.at(-1)!.outcome = 'cancelled'
            g.currentTaskId = undefined
          }
          rejectCandidate(g, why)
          g.feedback = why
        }
        g.status = 'running'
        g.pauseReason = g.detail = undefined
        g.deadlineMs = Date.now() + g.timeoutSec * 1000
        g.reworks = 0
      } else {
        requireStudio(g.status === 'running' || input.action === 'cancel', '目标已暂停。')
        haltStudio(g, input.action === 'cancel' ? undefined : 'user', input.action === 'cancel' ? '用户已取消。' : '用户已暂停。')
      }
      return g
    })!
  }

  runningIds() {
    return this.db.prepare("SELECT id FROM goal_runs JOIN studio_inputs ON goal_id=id WHERE status='running'").all().map(row => String(row.id))
  }

  advance(id: string) {
    this.change(() => {
      const g = this.load(id)
      return g?.status === 'running' ? g : undefined
    })
  }

  dispose() {
    for (const { timer } of this.deadlines.values()) clearTimeout(timer)
    this.deadlines.clear()
  }

  // Reserve the stage and record its task ID in the same transaction. A second
  // wake, including one on a different host, observes the reservation and waits.
  private change(update: () => StudioRun | undefined, studio?: StudioSnapshot) {
    let start: CollabTaskRecord | undefined
    let stop: string | undefined
    const run = this.tasks.transaction(() => {
      const g = update()
      if (!g) return
      if (g.status === 'running') {
        const next = nextStudioStage(g, this.tasks, this.store, () => studio ?? this.snapshot(g.id))
        if (next === 'wait') return g
        if (next === 'resume') {
          if (this.tasks.runs.resume(g.currentTaskId!)) {
            g.recoveries++
            const attempt = g.attempts.at(-1)!
            ;(attempt.recoveredAtMs ??= []).push(Date.now())
            start = this.tasks.getTask(g.currentTaskId!)
          } else haltStudio(g, 'interrupted', '步骤已暂停，请核对后继续。')
        } else if (next) {
          start = this.runtime.dispatchAsyncTask({
            kind: 'studio', studioPhase: g.phase, chainId: g.id, conversationId: g.conversationId, sessionId: g.sessionId,
            ownerIdOrName: next.ownerId, objective: next.objective, inspectOnly: true, deferStart: true, postResultToConversation: false,
          })
          g.currentTaskId = start.id
          g.attempts.push({ taskId: start.id, phase: g.phase, step: g.index, ownerId: start.ownerId, atMs: Date.now() })
        }
      }
      if (g.status !== 'running' && g.currentTaskId && this.tasks.cancelInTransaction(g.currentTaskId, g.detail)) {
        stop = g.currentTaskId
        g.attempts.at(-1)!.outcome = 'cancelled'
        g.currentTaskId = undefined
      }
      g.updatedAtMs = Date.now()
      this.db.prepare(`INSERT INTO goal_runs VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
        status=excluded.status, updated_at_ms=excluded.updated_at_ms, data=excluded.data`)
        .run(g.id, g.conversationId, g.sessionId ?? null, g.status, g.updatedAtMs, JSON.stringify(g))
      if (studio) this.db.prepare('INSERT INTO studio_inputs VALUES(?,?)').run(g.id, JSON.stringify(studio))
      if (g.status !== 'running' && g.pauseReason !== 'user' && g.status !== 'cancelled') {
        const taskId = g.accepted.at(-1)?.taskId
        const done = g.status === 'completed'
        this.tasks.inbox.push({ conversationId: g.conversationId, sessionId: g.sessionId, taskId: done ? taskId : undefined,
          kind: done ? 'task_completed' : 'note', title: (done ? '目标已完成 · ' : '目标已暂停 · ') + g.objective.slice(0, 60),
          body: (done && taskId ? this.tasks.getTask(taskId)?.result : g.detail) || g.objective })
      }
      return g
    })
    if (!run) return
    this.setDeadline(run)
    if (stop) this.stop(stop)
    if (start) this.start(start)
    return run
  }

  // One wake at the exact deadline, unchanged by lease checks and stage transitions.
  private setDeadline({ id, status, deadlineMs }: StudioRun) {
    const current = this.deadlines.get(id)
    if (status === 'running' && current?.at === deadlineMs) return
    clearTimeout(current?.timer)
    this.deadlines.delete(id)
    if (status !== 'running') return
    const timer = setTimeout(() => {
      this.deadlines.delete(id)
      try { this.advance(id) } catch (error) { reportTaskError('studio deadline failed', error, id) }
    }, Math.max(1, deadlineMs - Date.now())).unref()
    this.deadlines.set(id, { at: deadlineMs, timer })
  }
}
