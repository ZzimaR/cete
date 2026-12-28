import { historyTarget } from '@cete/contracts/sessions/catalog.ts'
import { createHash } from 'node:crypto'
import type { BotRecord, CollabTaskRecord } from '@cete/contracts/types.ts'
import { buildDeliveryStageSummary, cascadeFailDependents, reportTaskError } from './lifecycle.ts'
import { MAX_ASYNC_HOPS } from './executor.ts'
import type { CeteTaskInboxService } from './service.ts'
import type { CeteStore } from '../store.ts'

export const MAX_TASKS_PER_CHAIN = 24

export interface DispatchTaskInput {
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
 * 4. If no downstream tasks remain active, auto-wake `notifyBotId` (Coordinator) with the full stage table.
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
    cascadeFailDependents(chain.tasks, settledTask)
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
          const reason = dmOut.assignments?.get(nextBot.id) || '请接手继续推进'
          const handoffNote = [
            `[来自 @${owner.name} 的自动交接（前置任务 ${settledTask.id} 已完成）]`,
            `交接说明：${reason}`,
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
          chain.store.appendMessage(historyTarget(settledTask.conversationId, settledTask.sessionId), {
            role: 'bot',
            senderId: owner.id,
            senderName: owner.name,
            senderColor: owner.avatarColor,
            text: `**[自动接力已暂停]** 已达到最大自动接力上限（${MAX_ASYNC_HOPS} 棒），请确认当前进展并决定是否继续推进。`,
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

  if (spawnedDownstream > 0) return
  chain.afterDispatch(settledTask.chainId, () => wakeCoordinator(chain, settledTask, owner, postResultToConversation))
}

function wakeCoordinator(chain: TaskChain, settledTask: CollabTaskRecord, owner: BotRecord, postResultToConversation: boolean): void {
  const nextHop = (settledTask.hopCount ?? 0) + 1
  if (!settledTask.notifyBotId || settledTask.notifyBotId === owner.id || nextHop > MAX_ASYNC_HOPS) return
  const scope = { preview: true, conversationId: settledTask.conversationId, sessionId: settledTask.sessionId, chainId: settledTask.chainId }
  const stages = scope.chainId
    ? chain.tasks.listTasks({ ...scope, limit: MAX_TASKS_PER_CHAIN }).filter(t => t.mode === 'async')
    : [settledTask]
  if (stages.some(t => t.mode === 'async' && t.id !== settledTask.id &&
      ['pending', 'running', 'waiting', 'paused'].includes(t.status))) return
  const notifyBot = chain.store.getBot(settledTask.notifyBotId)
  if (!notifyBot || notifyBot.kind !== 'bot') return
  // Persist the restriction and evidence links so a resumed review keeps the same scope.
  const partialReview = !!scope.chainId && (stages.some(t => t.status === 'cancelled') ||
    chain.tasks.hasDeletedCancellation(scope.conversationId, scope.chainId))
  // Resolve results at execution, not when scheduling. Every contributor gets
  // the same evidence budget, independent of which worker finished last.
  const completed = stages.filter(t => t.status === 'completed').map(t => t.id)
  if (settledTask.status === 'cancelled' && !completed.length) return
  const outcomeLine = settledTask.status === 'completed'
    ? `@${owner.name} 已完成后台任务 ${settledTask.id}。`
    : `@${owner.name} 的后台任务 ${settledTask.id} 未成功（状态：${settledTask.status}${settledTask.terminationReason ? `/${settledTask.terminationReason}` : ''}）：${settledTask.error ?? '未知原因'}`
  const stageTable = buildDeliveryStageSummary(stages, scope.chainId)
  const wakeObjective = [
    `[自动唤醒 · 后台任务阶段已收口]`,
    outcomeLine,
    ...(stageTable ? [stageTable] : []),
    partialReview
      ? '用户已取消部分工作。仅汇总已完成的成果和取消造成的缺口，不要重新派发或接力。'
      : '按原需求和已有证据判断。仅在缺少必需检查或确需返工时用 cete_delegate_async 派发。复核只报告问题，不改文件，修复交回原作者。证据齐备时按用户要求交付。',
  ].join('\n\n')
  try {
    const stageIds = stages
      .filter(task => task.notifyBotId === notifyBot.id).map(task => task.id).sort()
    const wakeKey = createHash('sha256').update(JSON.stringify([notifyBot.id, stageIds])).digest('hex')
    chain.dispatchAsyncTask({
      wakeKey: 'task-review-' + wakeKey.slice(0, 24),
      ownerIdOrName: notifyBot.id,
      objective: wakeObjective,
      inspectOnly: partialReview,
      dependsOnTaskIds: completed,
      requesterId: owner.id,
      requesterName: owner.name,
      conversationId: settledTask.conversationId, sessionId: settledTask.sessionId,
      conversationName: settledTask.conversationName,
      // A partial review may read only the completed stages listed as dependencies.
      parentTaskId: partialReview ? undefined : settledTask.id,
      chainId: settledTask.chainId,
      hopCount: nextHop,
      postResultToConversation,
    })
  } catch (error) { reportTaskError('review dispatch failed', error, settledTask.id) }
}
