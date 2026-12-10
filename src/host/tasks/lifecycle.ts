import { clip } from '../text.ts'
import type { CollabTaskRecord } from '../../shared/types.ts'
import type { CeteTaskInboxService, PushInboxInput } from './service.ts'

// Log identifiers and error classes only. Task bodies and provider errors may contain secrets.
export function reportTaskError(operation: string, error: unknown, taskId?: string): void {
  console.warn('[cete:tasks]', operation, taskId ?? '', error instanceof Error ? error.name : 'unknown')
}

export function deliverTaskNotice(tasks: CeteTaskInboxService, notice: PushInboxInput): void {
  try {
    tasks.pushInbox(notice)
  } catch (error) {
    reportTaskError('inbox delivery failed', error, notice.taskId)
    try {
      tasks.deferNotice(notice)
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
      const check = tasks.evaluateDependencies(depTask)
      if (check.failedDeps.length > 0 || check.missingDepIds.length > 0) {
        const failNames = [
          ...check.failedDeps.map(d => `${d.id}(@${d.ownerName}:${d.status})`),
          ...check.missingDepIds.map(id => `${id}(不存在)`),
        ].join(', ')
        const reason = `前置依赖任务未完成：${failNames}`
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

export function buildDeliveryStageSummary(tasks: CeteTaskInboxService, conversationId: string, chainId?: string): string {
  const recent = tasks.listTasks(
    chainId ? { conversationId, chainId, limit: 24 } : { conversationId, limit: 12 },
  ).reverse()
  if (recent.length === 0) return ''
  const lines = recent.map(t => {
    const dur = t.startedAtMs && t.completedAtMs
      ? `${Math.max(1, Math.round((t.completedAtMs - t.startedAtMs) / 1000))}s`
      : (t.status === 'running' && t.startedAtMs ? `运行中 ${Math.max(1, Math.round((Date.now() - t.startedAtMs) / 1000))}s` : '-')
    const summary = t.error
      ? `错误: ${clip(t.error, 140)}`
      : (t.result ? clip(t.result, 160) : clip(t.objective, 100))
    return `- ${t.id} | @${t.ownerName} | ${t.status}${t.terminationReason ? `/${t.terminationReason}` : ''} | ${dur} | ${summary}`
  })
  return `[本次交付链完整阶段状态${chainId ? ` · ${chainId}` : ''}]\n${lines.join('\n')}`
}

