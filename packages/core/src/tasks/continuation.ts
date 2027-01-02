import { formatNotice, notice } from '@cete/contracts/notice.ts'
import { historyTarget } from '@cete/contracts/sessions/catalog.ts'
import type { BotRecord, CollabTaskRecord } from '@cete/contracts/types.ts'
import { CeteError } from '../errors.ts'
import { buildDeliveryStageSummary, cascadeFailDependents, MAX_TASKS_PER_CHAIN, reportTaskError, summaryRequests } from './lifecycle.ts'
import { nextDecision } from './decisions.ts'
import { MAX_ASYNC_HOPS } from './executor.ts'
import type { CeteTaskInboxService } from './service.ts'
import type { CeteStore } from '../store.ts'

export interface DispatchTaskInput extends Pick<CollabTaskRecord, 'kind' | 'studioPhase' | 'decision' | 'decisionFor' | 'noShell'> {
  retryOf?: string
  parentRunner?: string
  adaptiveReview?: boolean
  requestMessageId?: string
  reviewText?: string
  reviewerId?: string
  reviewReworks?: number
  verifierId?: string
  inspectOnly?: boolean
  firstLineChoices?: string[]
  wakeKey?: string
  deferStart?: boolean
  ownerIdOrName: string
  objective: string
  requesterId?: string
  requesterName?: string
  conversationId?: string
  sessionId?: string
  conversationName?: string
  parentTaskId?: string
  chainId?: string
  dependsOnTaskIds?: string[]
  notifyBotId?: string
  notifyBotName?: string
  hopCount?: number
  postResultToConversation?: boolean
}

interface TaskChain {
  tasks: CeteTaskInboxService
  store: Pick<CeteStore, 'getBot' | 'appendMessage'>
  startReadyTask(task: CollabTaskRecord): boolean
  dispatchAsyncTask(input: DispatchTaskInput): CollabTaskRecord
  afterDispatch(chainId: string | undefined, wake: () => void): void
}

/**
 * Event-driven channel continuation after an async background task settles:
 * 1. Inspect existing waiting dependent tasks first (dedup against worker `cete_handoff` to the same role!).
 * 2. Dispatch explicit `cete_handoff` targets that don't already have a waiting dependent task.
 * 3. Unblock ready dependent tasks (or cascade-fail them if upstream failed).
 * 4. If no downstream tasks remain active, auto-wake `notifyBotId` with the full stage table.
 */
export function continueTaskChain(
  chain: TaskChain,
  settledTask: CollabTaskRecord,
  owner: BotRecord,
  dmOut: { text: string; handoffTargets?: BotRecord[]; assignments?: Map<string, string> } | undefined,
  postResultToConversation: boolean,
): void {
  const nextHop = (settledTask.hopCount ?? 0) + 1
  let spawnedDownstream = 0

  // If upstream failed/cancelled, cascade-fail all waiting downstream dependents immediately.
  if (settledTask.status !== 'completed') {
    if (settledTask.status !== 'paused') cascadeFailDependents(chain.tasks, settledTask)
  } else {
    const dependents = chain.tasks.listDependentTasks(settledTask)
    const waitingDepByOwner = new Map<string, CollabTaskRecord>()
    for (const dep of dependents) {
      if (!waitingDepByOwner.has(dep.ownerId)) waitingDepByOwner.set(dep.ownerId, dep)
    }

    // 1. Explicit handoffs requested by the completed worker (deduplicated against pre-scheduled dependent tasks)
    if (dmOut?.handoffTargets && dmOut.handoffTargets.length > 0) {
      if (nextHop <= MAX_ASYNC_HOPS) {
        for (const nextBot of dmOut.handoffTargets) {
          const reason = dmOut.assignments?.get(nextBot.id) || 'Continue the work.'
          const handoffNote = [
            `[Handoff from @${owner.name} after ${settledTask.id}]`,
            reason,
          ].join('\n\n')
          const existingWaiting = waitingDepByOwner.get(nextBot.id)
          if (existingWaiting) {
            // Merge handoff context into the already-scheduled dependent task instead of spawning a duplicate!
            chain.tasks.appendObjectiveNote(existingWaiting.id, handoffNote)
            continue
          }
          try {
            chain.dispatchAsyncTask({
              ownerIdOrName: nextBot.id,
              requestMessageId: settledTask.requestMessageId,
              objective: handoffNote,
              requesterId: owner.id,
              requesterName: owner.name,
              conversationId: settledTask.conversationId, sessionId: settledTask.sessionId,
              conversationName: settledTask.conversationName,
              parentTaskId: settledTask.id,
              dependsOnTaskIds: [settledTask.id],
              chainId: settledTask.chainId,
              notifyBotId: settledTask.notifyBotId,
              notifyBotName: settledTask.notifyBotName,
              hopCount: nextHop,
              postResultToConversation,
            })
            spawnedDownstream += 1
          } catch (error) { reportTaskError('handoff failed', error, settledTask.id) }
        }
      } else if (postResultToConversation && chain.store.getBot(settledTask.conversationId)) {
        try {
          const message = notice('**[Handoffs paused]** After {count} handoffs, check progress before continuing.', { count: MAX_ASYNC_HOPS })
          chain.store.appendMessage(historyTarget(settledTask.conversationId, settledTask.sessionId), {
            role: 'bot',
            senderId: owner.id,
            senderName: owner.name,
            senderColor: owner.avatarColor,
            notice: message, text: formatNotice(message),
            modeUsed: owner.mode,
            status: 'done',
          })
        } catch {}
      }
    }

    // 2. Unblock ready waiting dependent tasks
    for (const depTask of dependents) {
      const refreshed = chain.tasks.getTask(depTask.id) ?? depTask
      const check = chain.tasks.evaluateDependencies(refreshed)
      if (check.ready && chain.startReadyTask(refreshed)) spawnedDownstream += 1
    }
  }

  if (spawnedDownstream > 0 && !settledTask.decision) return
  chain.afterDispatch(settledTask.chainId, () => {
    const summary = enqueueSummary(chain, settledTask)
    if (summary?.status === 'pending') chain.startReadyTask(summary)
  })
}

type SummaryHost = Pick<TaskChain, 'tasks' | 'store' | 'dispatchAsyncTask'>

export function enqueueSummary(chain: SummaryHost, settledTask: CollabTaskRecord) {
  try {
    return chain.tasks.consumeSummary(settledTask, () => notifyRequesters(chain, settledTask))
  } catch (error) {
    reportTaskError('summary queue failed', error, settledTask.id)
  }
}

function notifyRequesters(chain: SummaryHost, settledTask: CollabTaskRecord): CollabTaskRecord | undefined {
  const scope = { preview: 'model' as const, conversationId: settledTask.conversationId, sessionId: settledTask.sessionId, chainId: settledTask.chainId }
  const stages = scope.chainId
    ? chain.tasks.listTasks({ ...scope, mode: 'async', limit: MAX_TASKS_PER_CHAIN })
    : [settledTask]
  if (stages.some(t => ['pending', 'running', 'waiting', 'paused'].includes(t.status))) {
    const decision = nextDecision(stages, MAX_ASYNC_HOPS)
    if (!decision || chain.tasks.cancelledRun(settledTask)) return
    try {
      return chain.dispatchAsyncTask(decision)
    } catch (error) {
      if (!(error instanceof CeteError && ['CETE_INVALID_ARGS', 'CETE_NOT_FOUND'].includes(error.code))) throw error
      reportTaskError('decision dispatch failed', error, settledTask.id)
      return
    }
  }

  // A silent sibling can finish last. Resume one requester at a time, deepest first,
  // so the outer lead sees the nested report. Its completion checks the chain again.
  // A handoff keeps the original requester. Its extra hops must not move that
  // requester ahead of a nested one, or trigger a second reply on a handoff back.
  const firstHop = (group: CollabTaskRecord[]) => Math.min(...group.map(task => task.hopCount ?? 0))
  for (const { id, group, wakeKey } of summaryRequests(stages).sort((a, b) => firstHop(b.group) - firstHop(a.group))) {
    const nextHop = Math.max(...group.map(task => task.hopCount ?? 0)) + 1
    const returned = new Set<string>()
    for (const task of stages) {
      if (task.notifyBotId !== id || task.ownerId !== id || task.status !== 'completed') continue
      let parent = task.parentTaskId
      while (parent && !returned.has(parent)) {
        returned.add(parent)
        parent = group.find(t => t.id === parent)?.parentTaskId
      }
    }
    if (group.every(task => returned.has(task.id))) continue
    const notifyBot = chain.store.getBot(id)
    if (!notifyBot || notifyBot.kind !== 'bot' || notifyBot.id !== id) continue
    const source = group.find(task => task.id === settledTask.id) ?? group[0]!
    const completed = stages.filter(t => t.status === 'completed').map(t => t.id)
    // At the depth limit the only remaining action is to report the outcome.
    // This also closes a chain where the deepest worker failed.
    const cancelled = stages.some(t => t.status === 'cancelled') ||
      chain.tasks.cancelledRun(source)
    if (!completed.length && cancelled) return
    const assignment = summaryAssignment(stages, source, cancelled, nextHop >= MAX_ASYNC_HOPS)
    try {
      return chain.dispatchAsyncTask({
        kind: 'decision', wakeKey, ownerIdOrName: id, hopCount: Math.min(nextHop, MAX_ASYNC_HOPS), deferStart: true,
        requestMessageId: source.requestMessageId,
        requesterId: source.ownerId, requesterName: source.ownerName,
        conversationId: scope.conversationId, sessionId: scope.sessionId,
        conversationName: source.conversationName, chainId: scope.chainId,
        dependsOnTaskIds: completed,
        postResultToConversation: stages.every(t => t.postResultToConversation !== false),
        ...assignment,
      })
    } catch (error) {
      // A removed member or exhausted chain is final. A storage failure must
      // roll back the wake-up so another host can recover it.
      if (!(error instanceof CeteError && ['CETE_INVALID_ARGS', 'CETE_NOT_FOUND'].includes(error.code))) throw error
      reportTaskError('review dispatch failed', error, source.id)
    }
  }
}

function summaryAssignment(stages: CollabTaskRecord[], source: CollabTaskRecord, cancelled: boolean, depthLimit: boolean) {
  // Persist the restriction and evidence links so a resumed review keeps the same scope.
  const partialReview = cancelled || depthLimit
  const outcomeLine = source.status === 'completed'
    ? `@${source.ownerName} completed background task ${source.id}.`
    : `@${source.ownerName}'s background task ${source.id} did not succeed (${source.status}${source.terminationReason ? `/${source.terminationReason}` : ''}): ${source.error ?? 'Unknown reason'}`
  const stageTable = buildDeliveryStageSummary(stages, source.chainId)
  const wakeObjective = [
    '[Team summary]',
    outcomeLine,
    ...(stageTable ? [stageTable] : []),
    ...stages.filter(t => t.decision && !stages.some(d => d.decisionFor?.taskId === t.id))
      .map(t => '[Decision requested] ' + t.decision),
    cancelled
      ? 'The user cancelled some work. Report only completed results and remaining gaps. Do not delegate or hand off further work.'
      : depthLimit
      ? '[Delegation limit] Report results and gaps only. No further work may be assigned.'
      : 'Check the evidence against the original request. Use cete_delegate_async only for missing checks or necessary rework. Reviewers report issues without editing files. Return fixes to the author. Deliver as requested once the evidence is complete.',
  ].join('\n\n')
  return { objective: wakeObjective, inspectOnly: partialReview, parentTaskId: partialReview ? undefined : source.id }
}
