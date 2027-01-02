import { getDeniedAgentTools } from './turns/agent-tool-policy.ts'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { formatNotice, notice } from '@cete/contracts/notice.ts'
import type { ScheduledRun, ScheduledTask } from '@cete/contracts/types.ts'
import type { CeteRuntime } from './engine.ts'
import { CeteError, errorMessage } from './errors.ts'

type TaskInput = Omit<ScheduledTask, 'id' | 'nextAtMs'> & { id?: string }
const RUN_LEASE_MS = 15 * 60_000
const MAX_CONCURRENT_RUNS = 4

function parseCronField(field: string, min: number, max: number, normalizeSeven = false): Set<number> {
  const out = new Set<number>()
  for (const part of field.split(',')) {
    const trimmed = part.trim()
    if (!trimmed) throw new CeteError(notice('Invalid cron field "{field}".', { field }), 'CETE_INVALID_ARGS')
    const slashParts = trimmed.split('/')
    if (slashParts.length > 2) throw new CeteError(notice('Invalid cron field "{field}".', { field }), 'CETE_INVALID_ARGS')
    const [rangePart, stepPart] = slashParts
    if (!rangePart) throw new CeteError(notice('Invalid cron field "{field}".', { field }), 'CETE_INVALID_ARGS')
    if (stepPart !== undefined && !/^\d+$/.test(stepPart)) {
      throw new CeteError(notice('Invalid cron step "{step}".', { step: trimmed }), 'CETE_INVALID_ARGS')
    }
    const step = stepPart !== undefined ? Number(stepPart) : 1
    if (!Number.isInteger(step) || step < 1) throw new CeteError(notice('Invalid cron step "{step}".', { step: trimmed }), 'CETE_INVALID_ARGS')
    let start: number
    let end: number
    if (rangePart === '*') {
      start = min
      end = max
    } else if (rangePart.includes('-')) {
      const bounds = rangePart.split('-')
      if (bounds.length !== 2 || !/^\d+$/.test(bounds[0]!) || !/^\d+$/.test(bounds[1]!)) {
        throw new CeteError(notice('Invalid cron range "{range}".', { range: trimmed }), 'CETE_INVALID_ARGS')
      }
      const a = Number(bounds[0])
      const b = Number(bounds[1])
      if (a < min || b > max || a > b) {
        throw new CeteError(notice('Invalid cron range "{range}".', { range: trimmed }), 'CETE_INVALID_ARGS')
      }
      start = a
      end = b
    } else {
      if (!/^\d+$/.test(rangePart)) {
        throw new CeteError(notice('Invalid cron value "{value}".', { value: trimmed }), 'CETE_INVALID_ARGS')
      }
      const n = Number(rangePart)
      if (n < min || n > max) {
        throw new CeteError(notice('Invalid cron value "{value}".', { value: trimmed }), 'CETE_INVALID_ARGS')
      }
      start = n
      end = stepPart !== undefined ? max : n
    }
    for (let v = start; v <= end; v += step) {
      out.add(normalizeSeven && v === 7 ? 0 : v)
    }
  }
  if (out.size === 0) throw new CeteError(notice('Cron field "{field}" matched no values.', { field }), 'CETE_INVALID_ARGS')
  return out
}

export function nextCronMs(expr: string, fromMs: number): number {
  const parts = String(expr || '').trim().split(/\s+/)
  if (parts.length !== 5) {
    throw new CeteError(notice('Cron expression must have 5 fields: min hour dom month dow.'), 'CETE_INVALID_ARGS')
  }
  const minutes = parseCronField(parts[0]!, 0, 59)
  const hours = parseCronField(parts[1]!, 0, 23)
  const doms = parseCronField(parts[2]!, 1, 31)
  const months = parseCronField(parts[3]!, 1, 12)
  const dows = parseCronField(parts[4]!, 0, 7, true)
  const domWild = parts[2] === '*'
  const dowWild = parts[4] === '*'

  // Start at the next whole minute strictly after fromMs
  const d = new Date(fromMs)
  d.setSeconds(0, 0)
  d.setMinutes(d.getMinutes() + 1)

  const maxMinutes = 366 * 24 * 60
  for (let i = 0; i < maxMinutes; i += 1) {
    const mon = d.getMonth() + 1
    if (!months.has(mon)) {
      d.setMonth(d.getMonth() + 1, 1)
      d.setHours(0, 0, 0, 0)
      continue
    }
    const domMatch = doms.has(d.getDate())
    const dowMatch = dows.has(d.getDay())
    const dayOk = domWild && dowWild ? true
      : domWild ? dowMatch
      : dowWild ? domMatch
      : (domMatch || dowMatch)
    if (!dayOk) {
      d.setDate(d.getDate() + 1)
      d.setHours(0, 0, 0, 0)
      continue
    }
    if (!hours.has(d.getHours())) {
      d.setHours(d.getHours() + 1, 0, 0, 0)
      continue
    }
    if (!minutes.has(d.getMinutes())) {
      d.setMinutes(d.getMinutes() + 1, 0, 0)
      continue
    }
    return d.getTime()
  }
  throw new CeteError(notice('Cron expression "{expression}" has no matching time within one year.', { expression: expr }), 'CETE_INVALID_ARGS')
}

function computeNextAtMs(task: Pick<ScheduledTask, 'intervalMinutes' | 'cron'>, now: number): number {
  if (task.cron && task.cron.trim()) {
    return nextCronMs(task.cron.trim(), now)
  }
  return now + task.intervalMinutes * 60_000
}

export class CeteSchedules {
  private db?: DatabaseSync
  private timer?: ReturnType<typeof setInterval>
  private disposed = false
  private servicesReady = false
  private readonly activeRuns = new Map<string, { controller: AbortController; release: () => void }>()

  private readonly runtime: CeteRuntime

  constructor(runtime: CeteRuntime) {
    this.runtime = runtime
  }

  private filename(): string {
    return join(this.runtime.getStore().dataDir, 'schedules.sqlite')
  }

  private database(): DatabaseSync {
    if (this.disposed) throw new CeteError('Schedule service is disposed.', 'CETE_ABORTED')
    if (this.db) return this.db
    const sqlite = process.getBuiltinModule?.('node:sqlite') as typeof import('node:sqlite') | undefined
    if (!sqlite) throw new CeteError('Schedules require SQLite.', 'CETE_AGENT_UNAVAILABLE')
    const db = new sqlite.DatabaseSync(this.filename())
    db.exec(`
      PRAGMA busy_timeout=1500;
      CREATE TABLE IF NOT EXISTS scheduled_tasks (id TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS scheduled_runs (
        id TEXT PRIMARY KEY, task_id TEXT NOT NULL, started_at INTEGER NOT NULL, status TEXT NOT NULL, data TEXT NOT NULL
      );
    `)
    this.db = db
    return db
  }

  start(): void {
    if (this.disposed || this.timer) return
    this.servicesReady = true
    this.timer = setInterval(() => {
      try { if (this.db || existsSync(this.filename())) this.tick() } catch (error) { console.warn('[cete] unable to check schedules:', errorMessage(error)) }
    }, 15_000)
    this.timer.unref()
  }

  pause(): void {
    this.servicesReady = false
    clearInterval(this.timer)
    this.timer = undefined
    for (const [id, active] of this.activeRuns) {
      try { active.controller.abort() } catch {}
      try {
        const row = this.db?.prepare("SELECT data FROM scheduled_runs WHERE id=? AND status='running'").get(id)
        if (this.db && row) {
          this.finishRaw(this.db, { ...JSON.parse(String(row.data)), status: 'interrupted', finishedAtMs: Date.now() })
        }
      } catch {}
      try { active.release() } catch {}
    }
    this.activeRuns.clear()
  }

  dispose(): void {
    this.disposed = true
    this.pause()
    try { this.db?.close() } catch {}
    this.db = undefined
  }

  list(): { tasks: ScheduledTask[]; runs: ScheduledRun[] } {
    const db = this.database()
    return {
      tasks: db.prepare('SELECT data FROM scheduled_tasks ORDER BY rowid').all().map(row => JSON.parse(String(row.data))),
      runs: db.prepare('SELECT data FROM scheduled_runs ORDER BY started_at DESC LIMIT 100').all().map(row => JSON.parse(String(row.data))),
    }
  }

  save(input: TaskInput): ScheduledTask {
    const name = String(input.name ?? '').trim()
    const prompt = String(input.prompt ?? '').trim()
    const cron = typeof input.cron === 'string' ? input.cron.trim() : ''
    const intervalMinutes = Number(input.intervalMinutes || (cron ? 60 : 0))
    if (!name || name.length > 80 || !prompt || prompt.length > 8000) {
      throw new CeteError(notice('Provide a name (<= 80 chars) and a prompt (<= 8,000 chars).'), 'CETE_INVALID_ARGS')
    }
    if (cron) {
      // Validate cron expression upfront
      nextCronMs(cron, Date.now())
    } else if (!Number.isInteger(intervalMinutes) || intervalMinutes < 5 || intervalMinutes > 43_200) {
      throw new CeteError(notice('Provide a name, a prompt, and a recurring interval between 5 and 43,200 minutes.'), 'CETE_INVALID_ARGS')
    }
    const target = this.runtime.getStore().requireBot(input.botId)
    const rawSkillIds = Array.isArray(input.skillIds)
      ? [...new Set(input.skillIds.map(s => String(s ?? '').trim()).filter(Boolean))]
      : []
    if (rawSkillIds.length > 0) {
      const known = new Set(this.runtime.getStore().listSkills().map(s => s.id))
      for (const sid of rawSkillIds) {
        if (!known.has(sid)) {
          throw new CeteError(notice('Scheduled task references unknown skill "{id}".', { id: sid }), 'CETE_INVALID_ARGS')
        }
      }
    }
    const db = this.database()
    const id = input.id || randomUUID()
    let existing: ScheduledTask | undefined
    if (input.id) {
      const row = db.prepare('SELECT data FROM scheduled_tasks WHERE id = ?').get(input.id) as { data?: string } | undefined
      if (!row?.data) throw new CeteError(notice('Schedule does not exist.'), 'CETE_NOT_FOUND')
      existing = JSON.parse(String(row.data)) as ScheduledTask
    }
    const sessionId = this.runtime.getStore().resolveSessionId(target.id,
      input.sessionId === undefined && existing?.botId === target.id ? existing.sessionId : input.sessionId, true)
    const enabled = input.enabled === true
    const cadenceChanged = !existing
      || existing.intervalMinutes !== intervalMinutes
      || (existing.cron ?? '') !== cron
      || (!existing.enabled && enabled)
    const now = Date.now()
    const task: ScheduledTask = {
      id,
      name,
      prompt,
      botId: target.id,
      ...(sessionId ? { sessionId } : {}),
      ...(rawSkillIds.length > 0 ? { skillIds: rawSkillIds } : {}),
      intervalMinutes: Number.isInteger(intervalMinutes) && intervalMinutes >= 5 ? intervalMinutes : 60,
      ...(cron ? { cron } : {}),
      enabled,
      nextAtMs: cadenceChanged ? computeNextAtMs({ intervalMinutes, cron: cron || undefined }, now) : existing!.nextAtMs,
    }
    db.prepare('INSERT INTO scheduled_tasks VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data').run(id, JSON.stringify(task))
    if (this.servicesReady) this.start()
    return task
  }

  remove(id: string): void {
    this.database().prepare('DELETE FROM scheduled_tasks WHERE id = ?').run(id)
  }

  // A live host retains this OS-backed lock even when a turn exceeds its expected duration.
  private claimRun(id: string): (() => void) | undefined {
    const name = createHash('sha256').update(id).digest('hex')
    const path = join(this.runtime.getStore().dataDir, `schedule-run-${name}.sqlite`)
    const sqlite = process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite')
    const lock = new sqlite.DatabaseSync(path)
    try {
      lock.exec('BEGIN IMMEDIATE')
    } catch (error) {
      lock.close()
      const code = (error as { errcode?: number }).errcode
      if (code === 5 || code === 6) return undefined
      throw error
    }
    return () => {
      try { lock.close() } catch {}
      try { rmSync(path, { force: true }) } catch {}
    }
  }

  tick(manualId?: string): ScheduledRun | undefined {
    if (this.disposed) return undefined
    if (this.activeRuns.size >= MAX_CONCURRENT_RUNS) {
      if (manualId) throw new CeteError('Maximum concurrent scheduled runs reached.', 'CETE_RUN_ACTIVE')
      return undefined
    }
    const db = this.database()
    const now = Date.now()
    db.exec('BEGIN IMMEDIATE')
    let task: ScheduledTask | undefined
    let release: (() => void) | undefined
    let run: ScheduledRun | undefined
    try {
      const stale = db.prepare("SELECT data FROM scheduled_runs WHERE status = 'running' AND started_at < ?").all(now - RUN_LEASE_MS)
      for (const row of stale) {
        const entry: ScheduledRun = JSON.parse(String(row.data))
        const releaseStale = this.claimRun(entry.id)
        if (!releaseStale) continue
        releaseStale()
        const outcome = notice('Previous host stopped before recording an outcome.')
        this.finishRaw(db, { ...entry, status: 'interrupted', finishedAtMs: now, detail: formatNotice(outcome), notice: outcome })
      }
      const runningRows = db.prepare("SELECT data FROM scheduled_runs WHERE status = 'running'").all()
      const runningEntries = runningRows.map(row => JSON.parse(String(row.data)) as ScheduledRun)
      const runningTaskIds = new Set(runningEntries.map(r => r.taskId))
      const runningBotIds = new Set(runningEntries.map(r => r.botId))

      const tasks = db.prepare('SELECT data FROM scheduled_tasks').all().map(row => JSON.parse(String(row.data)) as ScheduledTask)
      if (runningEntries.length >= MAX_CONCURRENT_RUNS) {
        if (manualId) throw new CeteError('Maximum concurrent scheduled runs reached.', 'CETE_RUN_ACTIVE')
      } else if (manualId) {
        task = tasks.find(item => item.id === manualId)
        if (!task) throw new CeteError('Schedule does not exist.', 'CETE_NOT_FOUND')
        if (runningTaskIds.has(task.id) || runningBotIds.has(task.botId)) {
          throw new CeteError('Another scheduled run is already active for this task or target.', 'CETE_RUN_ACTIVE')
        }
      } else {
        task = tasks
          .filter(item => item.enabled && item.nextAtMs <= now && !runningTaskIds.has(item.id) && !runningBotIds.has(item.botId))
          .sort((a, b) => a.nextAtMs - b.nextAtMs)[0]
      }

      if (task) {
        run = { id: randomUUID(), taskId: task.id, taskName: task.name, botId: task.botId, ...(task.sessionId ? { sessionId: task.sessionId } : {}), startedAtMs: now, status: 'running' }
        release = this.claimRun(run.id)
        if (!release) throw new CeteError('Schedule claim is busy.', 'CETE_RUN_ACTIVE')
        db.prepare('INSERT INTO scheduled_runs VALUES (?, ?, ?, ?, ?)').run(run.id, task.id, now, run.status, JSON.stringify(run))
        if (!manualId) {
          const advanced = { ...task, nextAtMs: computeNextAtMs(task, now) }
          db.prepare('UPDATE scheduled_tasks SET data = ? WHERE id = ?').run(JSON.stringify(advanced), task.id)
        }
        db.exec("DELETE FROM scheduled_runs WHERE status != 'running' AND id NOT IN (SELECT id FROM scheduled_runs ORDER BY started_at DESC LIMIT 100)")
      }
      db.exec('COMMIT')
    } catch (error) {
      release?.()
      db.exec('ROLLBACK')
      throw error
    }
    if (!task || !run) return undefined
    const controller = new AbortController()
    const runId = run.id
    this.activeRuns.set(runId, { controller, release: release! })
    void this.execute(task, run, controller.signal)
      .catch(error => console.warn('[cete] unable to record scheduled outcome:', errorMessage(error)))
      .finally(() => { if (this.activeRuns.delete(runId)) release?.() })
    return run
  }

  private async execute(task: ScheduledTask, run: ScheduledRun, signal: AbortSignal): Promise<void> {
    const result: ScheduledRun = { ...run }
    try {
      const store = this.runtime.getStore()
      const boundSkillIds = task.skillIds ?? []
      let skillVersionSummary = ''
      if (boundSkillIds.length > 0) {
        const byId = new Map(store.listSkills().map(s => [s.id, s]))
        const missing = boundSkillIds.filter(sid => !byId.has(sid))
        if (missing.length > 0) {
          throw new CeteError(notice('Linked skills are no longer available: {skills}. Update the scheduled task.', {
            skills: missing.join(', '),
          }), 'CETE_NOT_FOUND')
        }
        const resolvedSkills = boundSkillIds.map(sid => byId.get(sid)!)
        const target = store.getBot(task.botId)
        if (target?.kind === 'bot') {
          const denied = new Set(getDeniedAgentTools(target))
          for (const sk of resolvedSkills) {
            const blocked = (sk.requiredTools ?? []).filter(tool => denied.has(tool))
            if (blocked.length > 0) {
              throw new CeteError(
                notice('Agent {agent} has disabled tools required by the skill {skill}: {tools}.', {
                  skill: sk.name, agent: target.name, tools: blocked.join(', '),
                }),
                'CETE_INVALID_ARGS',
              )
            }
          }
        } else if (target?.kind === 'room') {
          const members = target.memberIds
            .map(mid => store.getBot(mid))
            .filter((b): b is NonNullable<typeof b> => Boolean(b && b.kind === 'bot'))
          if (members.length > 0) {
            for (const sk of resolvedSkills) {
              for (const reqTool of sk.requiredTools ?? []) {
                const allBlocked = members.every(m => getDeniedAgentTools(m).includes(reqTool))
                if (allBlocked) {
                  throw new CeteError(
                    notice('All members of {room} have disabled a tool required by the skill {skill}: {tool}.', {
                      room: target.name, skill: sk.name, tool: reqTool,
                    }),
                    'CETE_INVALID_ARGS',
                  )
                }
              }
            }
          }
        }
        skillVersionSummary = resolvedSkills.map(s => `${s.name}@v${s.version ?? 1}`).join(', ')
      }

      const reply = await this.runtime.ask({
        botIdOrName: task.botId,
        sessionId: task.sessionId,
        scheduled: true,
        text: task.prompt,
        ...(boundSkillIds.length > 0 ? { explicitSkillIds: boundSkillIds } : {}),
        signal,
        onEvent: event => {
          if (event.type === 'run-start') {
            result.conversationRunId = event.runId
            this.finish(result)
          }
        },
      })
      const completed = reply.replies.filter(message => message.status === 'done').length
      const failed = reply.replies.filter(message => message.status === 'error')
      const aborted = reply.replies.length - completed - failed.length
      const names = [...new Set(failed.map(message => message.senderName || message.senderId).filter(Boolean))]
      result.status = signal.aborted ? 'interrupted'
        : completed && (failed.length || aborted) ? 'partial'
        : completed ? 'completed' : aborted ? 'interrupted' : 'failed'
      const error = failed[0]?.error
      result.notice = reply.replies.length
        ? notice('{completed} succeeded, {failed} failed, {aborted} aborted{skills}{agents}{reason}', {
          completed, failed: failed.length, aborted,
          skills: skillVersionSummary ? notice('. Skills: {names}', { names: skillVersionSummary }) : '',
          agents: names.length ? notice('. Failed agents: {names}', { names: names.join(', ') }) : '',
          reason: error ? notice('. Reason: {reason}', { reason: error.slice(0, 300) }) : '',
        })
        : notice('No replies received')
    } catch (error) {
      result.status = signal.aborted ? 'interrupted' : 'failed'
      result.notice = error instanceof CeteError && error.notice
        ? error.notice : notice('Reason: {reason}', { reason: errorMessage(error).slice(0, 500) })
    }
    result.detail = formatNotice(result.notice)
    this.finish({ ...result, finishedAtMs: Date.now() })
  }

  private finishRaw(db: DatabaseSync, run: ScheduledRun): void {
    db.prepare("UPDATE scheduled_runs SET status = ?, data = ? WHERE id = ? AND status = 'running'").run(run.status, JSON.stringify(run), run.id)
  }

  private finish(run: ScheduledRun): void {
    if (!this.db) return
    this.finishRaw(this.db, run)
  }
}
