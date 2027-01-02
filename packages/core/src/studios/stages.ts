import { studioTurnsLeft, studioTurnsNeeded, type StudioRun, type StudioSnapshot } from '@cete/contracts/studios.ts'
import { containsSecretPattern } from '@cete/contracts/secret-patterns.ts'
import type { CollabTaskRecord } from '@cete/contracts/types.ts'
import { CeteError } from '../errors.ts'
import type { CeteStore } from '../store.ts'
import { sourcePrompt, validateCitations } from './templates.ts'
import { checkReportLength, studioPrompt, normalized } from './report.ts'
import type { CeteTaskInboxService } from '../tasks/service.ts'

type Results = Pick<CeteTaskInboxService, 'getTask' | 'canReuseResult'>
type Reason = NonNullable<StudioRun['pauseReason']>

export function exhausted(g: StudioRun) {
  return studioTurnsLeft(g) < studioTurnsNeeded(g)
}

export function haltStudio(g: StudioRun, reason: Reason | undefined, detail: string) {
  g.status = reason ? 'paused' : 'cancelled'
  g.pauseReason = reason
  g.detail = detail
}

function matches(g: StudioRun, task: CollabTaskRecord, phase: StudioRun['phase'], owner?: string) {
  return task.inspectOnly && task.chainId === g.id && task.conversationId === g.conversationId &&
    task.sessionId === g.sessionId && task.ownerId === owner && task.kind === 'studio' && task.studioPhase === phase
}

export function stageResult(tasks: Results, g: StudioRun, id: string, step = g.index, review = false) {
  const task = tasks.getTask(id)
  const owner = review ? g.steps[step]?.reviewerId : g.steps[step]?.ownerId
  return task && matches(g, task, review ? 'review' : 'work', owner) && task.status === 'completed' &&
    task.result && tasks.canReuseResult(id, g.conversationId) ? task.result : undefined
}

// Reading a report and assigning the next stage require the same pairs of author and reviewer records.
export function acceptedResults(tasks: Results, g: StudioRun) {
  const results: string[] = []
  for (const [i, entry] of g.accepted.entries()) {
    const result = stageResult(tasks, g, entry.taskId, i)
    if (!result || g.steps[i]?.reviewerId === g.steps[i]?.ownerId || !stageResult(tasks, g, entry.reviewId, i, true)) return
    results.push(result)
  }
  return results
}

// Fold one settled task into the report under the task-store lock. Only the background
// scheduler can start the resulting request, after the updated report has committed.
export function nextStudioStage(g: StudioRun, tasks: Results, store: CeteStore, snapshot: () => StudioSnapshot | undefined) {
  const pause = (reason: Reason, detail: string) => haltStudio(g, reason, detail)
  if (Date.now() >= g.deadlineMs) return pause('timeout', '目标已超时，已停止执行。')
  const members = g.members.map(id => store.getBot(id))
  try {
    const room = store.getBot(g.conversationId)
    if (room?.kind !== 'room' || room.id !== g.conversationId ||
      store.resolveSessionId(room.id, g.sessionId, true) !== g.sessionId ||
      members.some((member, i) => member?.kind !== 'bot' || member.id !== g.members[i] || !room.memberIds.includes(member.id))) {
      return pause('invalidated', '会话或成员已改变，请核对。')
    }
  } catch (error) {
    if (!(error instanceof CeteError)) throw error
    return pause('invalidated', '原会话已不可用。')
  }
  const prior = acceptedResults(tasks, g)
  if (!prior) return pause('invalidated', '上游成果已失效，请重新核对。')
  const candidate = g.candidateId && stageResult(tasks, g, g.candidateId)
  if (g.phase === 'review' && !candidate) return pause('invalidated', '待审成果已失效。')
  const task = g.currentTaskId ? tasks.getTask(g.currentTaskId) : undefined
  if (g.currentTaskId && (!task || !matches(g, task, g.phase, g.attempts.at(-1)?.ownerId))) {
    return pause('invalidated', '当前任务已失效。')
  }
  if (task?.status === 'running' || task?.status === 'pending') return 'wait'
  const studio = snapshot()
  if (studio?.template !== g.studio) return pause('invalidated', '成果或复核记录已失效。')
  if (task) {
    if (task.status === 'paused') {
      if (exhausted(g)) return pause('budget', '已达到目标轮次上限。')
      if (task.pauseReason === 'interrupted' && g.recoveries < 2) return 'resume'
      return pause(task.pauseReason === 'interrupted' ? 'interrupted' : task.pauseReason ? 'invalidated' : 'user',
        '步骤已暂停，请核对后继续。')
    }
    g.currentTaskId = undefined
    const attempt = g.attempts.at(-1)!
    if (task.status === 'cancelled') {
      attempt.outcome = 'cancelled'
      return haltStudio(g, undefined, '任务已取消。')
    }
    if (task.status !== 'completed') {
      attempt.outcome = 'failed'
      return pause('failed', '步骤执行失败，请检查任务记录。')
    }
    if (!tasks.canReuseResult(task.id, g.conversationId) || containsSecretPattern(task.result ?? '')) {
      attempt.outcome = 'failed'
      return pause('invalidated', '步骤结果已过期或可能含有密钥。')
    }
    consume(g, task, tasks, studio)
    if (g.status !== 'running') return
    // A passing review advances the step during this wake. Include its draft in the very next assignment.
    if (candidate && g.accepted.length > prior.length) prior.push(candidate)
  }
  if (exhausted(g)) return pause('budget', g.feedback || '已达到目标轮次上限。')
  const step = g.steps[g.index]
  const ownerId = g.phase === 'review' ? step!.reviewerId : step!.ownerId
  const draft = g.candidateId ?? (g.phase === 'work' && g.feedback ?
    g.attempts.findLast(a => a.phase === 'work' && a.step === g.index && a.outcome === 'rejected')?.taskId : undefined)
  const objective = studioPrompt(g, prior.map(text => text.slice(0, 6000)),
    draft ? stageResult(tasks, g, draft)?.slice(0, 32000) : undefined, sourcePrompt(studio, g.index))
  return { ownerId, objective }
}

export function rejectCandidate(g: StudioRun, why: string) {
  const work = g.attempts.find(a => a.taskId === g.candidateId)!
  work.outcome = 'rejected'
  work.detail = why.slice(0, 600)
  g.phase = 'work'
  g.candidateId = undefined
}

function consume(g: StudioRun, task: CollabTaskRecord, tasks: Results, studio: StudioSnapshot) {
  const text = task.result?.trim() ?? ''
  const attempt = g.attempts.at(-1)!
  const reject = (why: string, stop?: Reason) => {
    attempt.outcome = 'rejected'
    g.feedback = attempt.detail = why.slice(0, 600)
    if (stop || g.reworks >= g.maxReworks) return haltStudio(g, stop ?? 'stalled', g.feedback)
    g.reworks++
  }
  if (/^BLOCKED\s*[|｜]/i.test(text)) return reject(text, 'blocked')
  if (g.phase !== 'review' && g.attempts.slice(0, -1).some(a => a.phase === g.phase &&
    a.step === g.index && a.outcome === 'rejected' && normalized(tasks.getTask(a.taskId)?.result ?? '') === normalized(text))) {
    return reject('重复交付相同内容，没有新进展。', 'stalled')
  }
  if (g.phase === 'work') {
    const size = Array.from(text).length
    if (!size || size > 16000) return reject('交付长度不符合要求，当前为 ' + size + ' 字符。')
    const why = checkReportLength(g, text) || validateCitations(g, studio, text)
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
      rejectCandidate(g, evidence)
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
