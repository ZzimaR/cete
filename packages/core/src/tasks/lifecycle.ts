import { clip } from '../text.ts'
import { createHash } from 'node:crypto'
import { redactSecrets } from '@cete/contracts/secret-patterns.ts'
import type { CollabTaskRecord } from '@cete/contracts/types.ts'
import type { PushInboxInput } from './records.ts'
import type { CeteTaskInboxService } from './service.ts'

export const SUMMARY_TASK_PREFIX = 'task-review-'
export const MAX_TASKS_PER_CHAIN = 24

// Admission and recovery must agree on which notifications share a report.
export function summaryRequests<T extends { id: string; ownerId: string; notifyBotId?: string | null }>(stages: T[]) {
  const requests = new Map<string, T[]>()
  for (const stage of stages) {
    if (!stage.notifyBotId || stage.notifyBotId === stage.ownerId) continue
    const group = requests.get(stage.notifyBotId) ?? []
    group.push(stage)
    requests.set(stage.notifyBotId, group)
  }
  return [...requests].flatMap(([id, group]) => {
    const stageIds = group.map(task => task.id).sort()
    const digest = createHash('sha256').update(JSON.stringify([id, stageIds])).digest('hex')
    const wakeKey = SUMMARY_TASK_PREFIX + digest.slice(0, 24)
    return stages.some(task => task.id === wakeKey) ? [] : [{ id, group, wakeKey }]
  })
}

// Scheduling and publication must agree on whether another report is due.
// A handoff back to the requester has already answered that branch.
export function pendingReports(stages: CollabTaskRecord[]) {
  return summaryRequests(stages).filter(({ id, group }) => {
    const returned = new Set<string>()
    for (const task of stages) {
      if (task.notifyBotId !== id || task.ownerId !== id || task.status !== 'completed') continue
      let parent = task.parentTaskId
      while (parent && !returned.has(parent)) {
        returned.add(parent)
        parent = group.find(t => t.id === parent)?.parentTaskId
      }
    }
    return !group.every(task => returned.has(task.id))
  })
}

// Log identifiers and error classes only. Task bodies and provider errors may contain secrets.
export function reportTaskError(operation: string, error: unknown, taskId?: string): void {
  console.warn('[cete:tasks]', operation, taskId ?? '', error instanceof Error ? error.name : 'unknown')
}

export function deliverTaskNotice(tasks: CeteTaskInboxService, notice: PushInboxInput): void {
  try {
    tasks.inbox.push(notice)
  } catch (error) {
    reportTaskError('inbox delivery failed', error, notice.taskId)
    try {
      tasks.inbox.defer(notice)
    } catch (storageError) {
      reportTaskError('inbox retry storage failed', storageError, notice.taskId)
    }
  }
}

export function cascadeFailDependents(tasks: CeteTaskInboxService, settledTask: CollabTaskRecord): void {
  const queue: CollabTaskRecord[] = [settledTask]
  const visited = new Set<string>([settledTask.id])
  while (queue.length > 0) {
    const current = queue.shift()!
    const dependents = tasks.listDependentTasks(current)
    for (const depTask of dependents) {
      if (visited.has(depTask.id)) continue
      visited.add(depTask.id)
      const { blockers } = tasks.evaluateDependencies(depTask)
      if (blockers) {
        const reason = `前置依赖任务未完成：${blockers}`
        const marked = tasks.failWaiting(depTask.id, reason)
        if (marked) {
          deliverTaskNotice(tasks, {
            recipientId: 'user',
            fromBotId: depTask.ownerId,
            fromBotName: depTask.ownerName,
            conversationId: depTask.conversationId,
            conversationName: depTask.conversationName,
            taskId: depTask.id,
            kind: 'task_failed',
            title: `${depTask.ownerName} 的待执行任务因前置未完成已中止`,
            body: reason,
          })
          queue.push(marked)
        }
      }
    }
  }
}

export function buildDeliveryStageSummary(stages: readonly CollabTaskRecord[], chainId?: string): string {
  const recent = stages.slice(0, chainId ? stages.length : 12).reverse()
  if (recent.length === 0) return ''
  const lines = recent.map(t => {
    const dur = t.startedAtMs && t.completedAtMs
      ? `${Math.max(1, Math.round((t.completedAtMs - t.startedAtMs) / 1000))}s`
      : (t.status === 'running' && t.startedAtMs ? `Running ${Math.max(1, Math.round((Date.now() - t.startedAtMs) / 1000))}s` : '-')
    const summary = t.error
      ? `Error: ${clip(redactSecrets(t.error), 140)}`
      : clip(redactSecrets(t.objective), 100)
    return `- ${t.id} | @${t.ownerName} | ${t.status}${t.terminationReason ? `/${t.terminationReason}` : ''} | ${dur} | ${summary}`
  })
  return `[Delivery stages${chainId ? ` · ${chainId}` : ''}]\n${lines.join('\n')}`
}

