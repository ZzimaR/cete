import type { CollabTaskRecord, MessageRecord } from '@cete/contracts/types.ts'
import { historyTarget } from '@cete/contracts/sessions/catalog.ts'
import { CeteError } from '../errors.ts'
import type { CeteStore } from '../store.ts'
import { taskDelivery, taskMessageId } from './delivery.ts'
import type { CeteTaskInboxService } from './service.ts'
import { canReadTask } from './visibility.ts'

type Scope = Pick<CollabTaskRecord, 'conversationId' | 'sessionId'>

function published(task: CollabTaskRecord, scope: Scope, message?: MessageRecord) {
  return task.status === 'completed' && canReadTask(task, scope) && message?.taskReceipt &&
    message.id === taskMessageId(task) && message.senderId === task.ownerId && message.status === 'done' &&
    message.notice?.params?.id === task.id
}

/** A report opens the original behind a public receipt, never a private task or a copy in a branch. */
export function readReport(tasks: CeteTaskInboxService, store: CeteStore, scope: Scope, id: string) {
  const task = tasks.getTask(id)
  if (task && task.result && canReadTask(task, scope)) {
    const ref = historyTarget(scope.conversationId, scope.sessionId)
    const message = store.getMessagesAround(ref, taskMessageId(task), 0)?.[0]
    if (published(task, scope, message)) return { text: task.result, outdated: !tasks.canReuseResult(id, scope.conversationId) }
  }
  throw new CeteError('Report unavailable in this session.', 'CETE_NOT_FOUND')
}

/** Reconstruct presentation fields for existing receipts, without rewriting history or its cursors. */
export function restoreDeliveryLinks(tasks: CeteTaskInboxService, scope: Scope, messages: MessageRecord[]) {
  let request: MessageRecord | undefined
  const starts = new Map<string, NonNullable<MessageRecord['replyStart']>>()
  for (const message of messages) {
    if (message.role === 'user') {
      request = message
      starts.clear()
      continue
    }
    if (!message.taskReceipt) {
      const start = message.senderId && starts.get(message.senderId)
      const delegated = start && !message.replyStart && message.steps?.find(step => step.name === 'cete_delegate_async' &&
        step.startedAtMs <= start.atMs && step.endedAtMs != null && step.endedAtMs >= start.atMs)
      if (start && delegated) {
        message.replyStart = { ...start, atMs: message.steps?.[0]?.startedAtMs ?? delegated.startedAtMs }
      }
      starts.clear()
      continue
    }
    const id = message.notice?.params?.id
    if (message.delivery || message.status !== 'done' || typeof id !== 'string') continue
    const task = tasks.getTask(id)
    if (!task?.result || !published(task, scope, message)) continue
    message.delivery = taskDelivery(task, task.result, tasks)
    if (message.delivery.kind === 'report') {
      delete message.replyToBotId
      delete message.replyToBotName
    }
    if (message.delivery.kind === 'contribution' && request && request.id === task.requestMessageId && !starts.has(task.requesterId)) {
      starts.set(task.requesterId, { afterSeq: message.seq - 1, atMs: task.createdAtMs })
    }
  }
}
