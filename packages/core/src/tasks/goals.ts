import { randomUUID } from 'node:crypto'
import { studioTurnsLeft, studioTurnsNeeded, type GoalInput, type GoalRecord } from '@cete/contracts/goals.ts'
import type { StudioSnapshot } from '@cete/contracts/studios.ts'
import { sourcePrompt, validateCitations } from '../studios/templates.ts'
import type { CollabTaskRecord } from '@cete/contracts/types.ts'
import { containsSecretPattern } from '@cete/contracts/secret-patterns.ts'
import type { CeteRuntime } from '../engine.ts'
import { CeteError } from '../errors.ts'
import { reportTaskError } from './lifecycle.ts'
import { bounded, checks, checkReportLength, checkText, goalPrompt, goalText, normalized, readPlan, requireGoal, stepPlan } from './goal-plan.ts'

type Scope = Pick<GoalInput, 'conversationId' | 'sessionId'>
type Control = Scope & { id: string; action: 'pause' | 'resume' | 'cancel'; guidance?: string }
type Effects = { start?: CollabTaskRecord; stop?: string }
type Reason = NonNullable<GoalRecord['pauseReason']>

function exhausted(g: GoalRecord) {
  return g.studio ? studioTurnsLeft(g) < studioTurnsNeeded(g) : g.attempts.length + g.recoveries >= g.maxTurns
}

// Older goals recorded the template only in the evidence snapshot. Never return the evidence in a list.
const selectGoals = `SELECT g.data, coalesce(json_extract(g.data, '$.studio'),
  (SELECT json_extract(data, '$.template') FROM studio_inputs WHERE goal_id=g.id)) AS studio FROM goal_runs g`

function readGoal(row: Record<string, unknown>) {
  const goal = JSON.parse(String(row.data)) as GoalRecord
  if (row.studio === 'research' || row.studio === 'analysis') goal.studio = row.studio
  return goal
}

export class GoalService {
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>()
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
    requireGoal(typeof input.conversationId === 'string' && input.conversationId.trim() &&
      (input.sessionId === undefined || (typeof input.sessionId === 'string' && input.sessionId.trim())), '无效的群聊或会话。')
    const room = this.store.getBot(input.conversationId)
    requireGoal(room?.kind === 'room' && room.id === input.conversationId, '需要有效的群聊。')
    return { room, sessionId: this.store.resolveSessionId(room.id, input.sessionId, write) }
  }

  private load(id: string) {
    requireGoal(typeof id === 'string' && id, '缺少目标 ID。')
    const row = this.db.prepare(selectGoals + ' WHERE g.id=?').get(id)
    return row && readGoal(row)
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
    return { ...g, result: g.studio ? this.studioResults(g).at(-1) : this.tasks.getTask(g.accepted.at(-1)!.taskId)?.result }
  }

  list(input: Scope) {
    const { room, sessionId } = this.scope(input)
    return this.db.prepare(selectGoals + ` WHERE conversation_id=? AND session_id IS ?
      ORDER BY updated_at_ms DESC LIMIT 50`).all(room.id, sessionId ?? null).map(readGoal)
  }

  private snapshot(id: string) {
    const row = this.db.prepare('SELECT data FROM studio_inputs WHERE goal_id=?').get(id)
    return row && JSON.parse(String(row.data)) as StudioSnapshot
  }

  delivery(input: Scope & { id: string }) {
    const g = this.scoped(input)
    const snapshot = this.snapshot(g.id)
    requireGoal(snapshot && g.status === 'completed', '尚无已完成的工作室交付。')
    return { g, snapshot, results: this.studioResults(g) }
  }

  private studioResults(g: GoalRecord) {
    requireGoal(g.accepted.length === g.steps.length, '成果或复核记录已失效。')
    return g.accepted.map(entry => {
      const text = this.usable(g, entry.taskId)
      requireGoal(text && this.usable(g, entry.reviewId), '成果或复核记录已失效。')
      return text
    })
  }

  create(input: GoalInput, studio?: StudioSnapshot) {
    const { room, sessionId } = this.scope(input, true)
    const members = [...new Set(room.memberIds)]
    requireGoal(members.length >= 2, '至少需要两位团队成员。')
    const steps = input.steps === undefined ? [] : stepPlan(input.steps, members)
    requireGoal(!steps.length || input.planSize === undefined, '指定步骤和自动规划步数不可同时设置。')
    const planSize = input.planSize === undefined ? undefined : bounded(input.planSize, 2, 2, 6)
    const now = Date.now()
    const timeoutSec = bounded(input.timeoutSec, 1800, 1, 86400)
    const g: GoalRecord = {
      id: 'goal-' + randomUUID(), conversationId: room.id, sessionId, members, steps, planSize,
      ...(studio && { studio: studio.template }),
      objective: goalText(input.objective, 4000), ...checks(input),
      status: 'running', phase: steps.length ? 'work' : 'plan', index: 0,
      accepted: [], attempts: [], maxTurns: bounded(input.maxTurns, 20, 1, 24),
      maxReworks: bounded(input.maxReworks, 2, 0, 3), reworks: 0, recoveries: 0,
      createdAtMs: now, updatedAtMs: now, timeoutSec, deadlineMs: now + timeoutSec * 1000,
    }
    this.change(() => g, studio)
    return g
  }

  control(input: Control) {
    requireGoal(['pause', 'resume', 'cancel'].includes(input.action), '未知目标操作。')
    return this.change(effects => {
      const g = this.scoped(input, true)
      requireGoal(g.status === 'running' || g.status === 'paused', '目标已结束。')
      if (input.action === 'resume') {
        requireGoal(g.status === 'paused', '目标正在运行。')
        requireGoal(!exhausted(g), '已用尽轮次，请创建新目标。')
        if (input.guidance !== undefined) g.guidance = input.guidance === '' ? undefined : goalText(input.guidance, 1200)
        const candidate = g.candidateId && this.usable(g, g.candidateId)
        const why = candidate && checkReportLength(g, candidate)
        if (why) {
          // A review may have finished just before pause, under the old guidance.
          if (g.currentTaskId) {
            g.attempts.at(-1)!.outcome = 'cancelled'
            g.currentTaskId = undefined
          }
          this.rejectCandidate(g, why)
          g.feedback = why
        }
        g.status = 'running'
        g.pauseReason = g.detail = undefined
        g.deadlineMs = Date.now() + g.timeoutSec * 1000
        g.reworks = 0
      } else {
        requireGoal(g.status === 'running' || input.action === 'cancel', '目标已暂停。')
        this.halt(g, effects, input.action === 'cancel' ? undefined : 'user', input.action === 'cancel' ? '用户已取消。' : '用户已暂停。')
      }
      return g
    })!
  }

  recover() {
    for (const row of this.db.prepare("SELECT id FROM goal_runs WHERE status='running'").all()) {
      try { this.advance(String(row.id)) } catch (error) { reportTaskError('goal recovery failed', error, String(row.id)) }
    }
  }

  advance(id: string) {
    this.change(() => {
      const g = this.load(id)
      return g?.status === 'running' ? g : undefined
    })
  }

  dispose() {
    for (const timer of this.timers.values()) clearTimeout(timer)
    this.timers.clear()
  }

  // Only database work under the write lock. Launch/abort and timers follow commit.
  private change(update: (effects: Effects) => GoalRecord | undefined, studio?: StudioSnapshot) {
    const effects: Effects = {}
    let goal: GoalRecord | undefined
    this.tasks.transaction(() => {
      const g = goal = update(effects)
      if (!g) return
      if (g.status === 'running') this.tick(g, effects, studio ?? this.snapshot(g.id))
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
    })
    if (!goal) return
    const id = goal.id
    clearTimeout(this.timers.get(id))
    this.timers.delete(id)
    if (goal.status === 'running') {
      this.timers.set(id, setTimeout(() => {
        try { this.advance(id) } catch (error) { reportTaskError('goal deadline failed', error, id) }
      }, Math.max(1, goal.deadlineMs - Date.now())).unref())
    }
    if (effects.stop) this.stop(effects.stop)
    if (effects.start) this.start(effects.start)
    return goal
  }

  private halt(g: GoalRecord, effects: Effects, reason: Reason | undefined, detail: string) {
    if (g.currentTaskId && this.tasks.cancelInTransaction(g.currentTaskId, detail)) {
      effects.stop = g.currentTaskId
      g.attempts.at(-1)!.outcome = 'cancelled'
      g.currentTaskId = undefined
    }
    g.status = reason ? 'paused' : 'cancelled'
    g.pauseReason = reason
    g.detail = detail
  }

  private usable(g: GoalRecord, id: string) {
    const task = this.tasks.getTask(id)
    return task && task.chainId === g.id && task.conversationId === g.conversationId && task.sessionId === g.sessionId &&
      task.inspectOnly && task.status === 'completed' && task.result && this.tasks.canReuseResult(id, g.conversationId)
      ? task.result : undefined
  }

  private tick(g: GoalRecord, effects: Effects, studio?: StudioSnapshot) {
    const pause = (reason: Reason, detail: string) => this.halt(g, effects, reason, detail)
    if (Date.now() >= g.deadlineMs) return pause('timeout', '目标已超时，已停止执行。')
    try {
      const { room, sessionId } = this.scope(g, true)
      if (sessionId !== g.sessionId || g.members.some(id => !room.memberIds.includes(id) || this.store.getBot(id)?.id !== id)) {
        return pause('invalidated', '会话或成员已改变，请核对。')
      }
    } catch (error) {
      if (!(error instanceof CeteError)) throw error
      return pause('invalidated', '原会话已不可用。')
    }
    const prior: string[] = []
    for (const entry of g.accepted) {
      const result = this.usable(g, entry.taskId)
      if (!result || !this.usable(g, entry.reviewId)) return pause('invalidated', '上游成果已失效，请重新核对。')
      prior.push(result.slice(0, studio ? 6000 : 1800))
    }
    if (g.candidateId && !this.usable(g, g.candidateId)) return pause('invalidated', '待审成果已失效。')
    if (g.currentTaskId) {
      const task = this.tasks.getTask(g.currentTaskId)
      if (!task?.inspectOnly || task.chainId !== g.id || task.conversationId !== g.conversationId ||
        task.sessionId !== g.sessionId || task.ownerId !== g.attempts.at(-1)?.ownerId) return pause('invalidated', '当前任务已失效。')
      if (task.status === 'running' || task.status === 'pending') return
      if (task.status === 'paused' && task.pauseReason === 'interrupted' && g.recoveries < 2 && !exhausted(g) &&
        this.tasks.runs.resume(task.id)) {
        g.recoveries++
        const attempt = g.attempts.at(-1)!
        ;(attempt.recoveredAtMs ??= []).push(Date.now())
        effects.start = this.tasks.getTask(task.id)
        return
      }
      if (task.status === 'paused') {
        if (exhausted(g)) return pause('budget', '已达到目标轮次上限。')
        return pause(task.pauseReason === 'interrupted' ? 'interrupted' : task.pauseReason ? 'invalidated' : 'user',
          '步骤已暂停，请核对后继续。')
      }
      g.currentTaskId = undefined
      const attempt = g.attempts.at(-1)!
      if (task.status === 'cancelled') {
        attempt.outcome = 'cancelled'
        return this.halt(g, effects, undefined, '任务已取消。')
      }
      if (task.status !== 'completed') {
        attempt.outcome = 'failed'
        return pause('failed', '步骤执行失败，请检查任务记录。')
      }
      if (!this.tasks.canReuseResult(task.id, g.conversationId) || containsSecretPattern(task.result ?? '')) {
        attempt.outcome = 'failed'
        return pause('invalidated', '步骤结果已过期或可能含有密钥。')
      }
      this.consume(g, task, effects, studio)
      if (g.status !== 'running') return
    }
    if (exhausted(g)) return pause('budget', (g.studio && g.feedback) || '已达到目标轮次上限。')
    const step = g.steps[g.index]
    const ownerId = g.phase === 'plan' ? g.members[0]! : g.phase === 'review' ? step!.reviewerId! : step!.ownerId
    const roster = g.members.map((id, i) => {
      const member = this.store.getBot(id)!
      return (i + 1) + '. ' + member.name + ' ' + (member.description || '').slice(0, 160)
    })
    const draft = g.candidateId ?? (g.phase === 'work' && g.feedback ?
      g.attempts.findLast(a => a.phase === 'work' && a.step === g.index && a.outcome === 'rejected')?.taskId : undefined)
    const prompt = goalPrompt(g, roster, prior, draft ? this.usable(g, draft)?.slice(0, 32000) : undefined,
      studio && sourcePrompt(studio, g.index))
    const task = this.runtime.dispatchAsyncTask({ conversationId: g.conversationId, sessionId: g.sessionId,
      ownerIdOrName: ownerId, objective: prompt, inspectOnly: true, chainId: g.id,
      wakeKey: 'task-' + g.id + '-' + (g.attempts.length + 1), deferStart: true, postResultToConversation: false })
    g.currentTaskId = task.id
    g.attempts.push({ taskId: task.id, phase: g.phase, step: g.index, ownerId, atMs: Date.now() })
    effects.start = task
  }

  private rejectCandidate(g: GoalRecord, why: string) {
    const work = g.attempts.find(a => a.taskId === g.candidateId)!
    work.outcome = 'rejected'
    work.detail = why.slice(0, 600)
    g.phase = 'work'
    g.candidateId = undefined
  }

  private consume(g: GoalRecord, task: CollabTaskRecord, effects: Effects, studio?: StudioSnapshot) {
    const text = task.result?.trim() ?? ''
    const attempt = g.attempts.at(-1)!
    const reject = (why: string, stop?: Reason) => {
      attempt.outcome = 'rejected'
      g.feedback = attempt.detail = why.slice(0, 600)
      if (stop || g.reworks >= g.maxReworks) return this.halt(g, effects, stop ?? 'stalled', g.feedback)
      g.reworks++
    }
    if (/^BLOCKED\s*[|｜]/i.test(text)) return reject(text, 'blocked')
    if (g.phase !== 'review' && g.attempts.slice(0, -1).some(a => a.phase === g.phase &&
      a.step === g.index && a.outcome === 'rejected' && normalized(this.tasks.getTask(a.taskId)?.result ?? '') === normalized(text))) {
      return reject('重复交付相同内容，没有新进展。', 'stalled')
    }
    if (g.phase === 'plan') {
      try { g.steps = readPlan(text, g.members, g.planSize) } catch (error) {
        if (error instanceof CeteError) return reject(error.message)
        throw error
      }
      attempt.outcome = 'accepted'
      g.phase = 'work'
    } else if (g.phase === 'work') {
      const step = g.steps[g.index]!
      const why = checkText(text, step) || (g.index === g.steps.length - 1 && checkText(text, g)) ||
        (studio && (checkReportLength(g, text) || validateCitations(g, studio, text)))
      if (why) return reject(why)
      attempt.outcome = 'submitted'
      g.candidateId = task.id
      g.phase = 'review'
      g.feedback = undefined
      return
    } else {
      const verdict = /^(PASS|FAIL)\s*[|｜]\s*([\s\S]+)$/i.exec(text)
      if (!verdict || normalized(verdict[2]!).length < 4 || /^(?:PASS|FAIL)\s*[|｜]/im.test(verdict[2]!)) {
        return reject('复核须给出唯一判定 PASS|核实依据 或 FAIL|问题及修正建议。')
      }
      const evidence = verdict[2]!.trim().slice(0, 2000)
      if (verdict[1]!.toUpperCase() === 'FAIL') {
        this.rejectCandidate(g, evidence)
        return reject(evidence)
      }
      const work = g.attempts.find(a => a.taskId === g.candidateId)!
      work.outcome = attempt.outcome = 'accepted'
      g.accepted.push({ taskId: g.candidateId!, reviewId: task.id, evidence })
      g.candidateId = undefined
      if (++g.index === g.steps.length) g.status = 'completed'
      else g.phase = 'work'
    }
    g.feedback = undefined
    g.reworks = 0
  }
}
