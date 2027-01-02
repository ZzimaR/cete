import { createHash } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { formatNotice, notice } from '@cete/contracts/notice.ts'
import { historyTarget } from '@cete/contracts/sessions/catalog.ts'
import type { BotRecord, CollabTaskRecord } from '@cete/contracts/types.ts'
import { CeteError } from '../errors.ts'
import type { MessageInput } from '../sessions/history.ts'
import type { CeteStore } from '../store.ts'
import { clipMarkdown } from '../text.ts'
import type { TeammateResult } from './executor.ts'
import { MAX_TASKS_PER_CHAIN, pendingReports, reportTaskError } from './lifecycle.ts'
import type { CeteTaskInboxService } from './service.ts'

export function installTaskDeliverySchema(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS pending_task_deliveries (
      task_id TEXT PRIMARY KEY, payload TEXT NOT NULL
    );
    CREATE TRIGGER IF NOT EXISTS remove_task_delivery AFTER DELETE ON collab_tasks
    BEGIN
      DELETE FROM pending_task_deliveries WHERE task_id = OLD.id;
    END;
  `)
}

function reviewNotice(task: CollabTaskRecord) {
  const acceptance = task.acceptance
  if (acceptance?.reviewer) return notice('@{reviewer} completed a read-only review · Revisions {count}\n\n', {
    reviewer: acceptance.reviewer.name, count: acceptance.reworks.length,
  })
}

export function reviewReceipt(task: CollabTaskRecord) {
  const review = reviewNotice(task)
  return review ? formatNotice(review) : ''
}

export const PUBLIC_DELIVERY_LIMIT = 4000

/** Bound the history snapshot. The reader can open the original task separately. */
export function publicDeliveryText(text: string) {
  return text.length > PUBLIC_DELIVERY_LIMIT ? clipMarkdown(text, 1200) : text
}

function deliveryNotice(task: CollabTaskRecord, text: string) {
  const visible = publicDeliveryText(text)
  return notice('**[Background task completed · {id}]**\n\n{review}{body}{more}', {
    id: task.id, review: reviewNotice(task) ?? '', body: visible,
    more: visible !== text ? notice('\n\nFull result available in Tasks or Inbox.') : '',
  })
}

export function deliveryReceiptText(task: CollabTaskRecord, text: string) {
  return formatNotice(deliveryNotice(task, text))
}

// Evaluate both at turn start and at commit. A lead can discover missing work
// and delegate it, in which case this turn becomes another contribution.
export function deliveryKind(task: CollabTaskRecord, tasks?: CeteTaskInboxService): NonNullable<MessageInput['delivery']>['kind'] {
  if (task.kind !== 'decision') return task.notifyBotId && task.notifyBotId !== task.ownerId ? 'contribution' : 'answer'
  if (task.decisionFor || task.postResultToConversation === false) return 'contribution'
  if (tasks && task.chainId) {
    const stages = tasks.listTasks({ mode: 'async', preview: true, limit: MAX_TASKS_PER_CHAIN,
      chainId: task.chainId, conversationId: task.conversationId, sessionId: task.sessionId })
    // An outer report may be pending now, or already on disk when reading an older receipt.
    if (pendingReports(stages).length || stages.some(stage => stage.kind === 'decision' && !stage.decisionFor &&
        stage.dependsOnTaskIds?.includes(task.id))) return 'contribution'
  }
  return 'report'
}

export function taskDelivery(task: CollabTaskRecord, text: string, tasks?: CeteTaskInboxService): NonNullable<MessageInput['delivery']> {
  return { taskId: task.id, kind: deliveryKind(task, tasks), groupId: task.chainId, length: Array.from(text).length }
}

export function taskMessage(task: CollabTaskRecord, owner: BotRecord, startedAtMs: number, result: TeammateResult | string,
  requester?: BotRecord, sharedDecisionRefs?: MessageInput['sharedDecisionRefs'], tasks?: CeteTaskInboxService): MessageInput {
  const sender = {
    role: 'bot' as const, taskReceipt: true as const, senderId: owner.id, senderName: owner.name, senderColor: owner.avatarColor,
    ...(owner.avatarPreset && { senderAvatar: owner.avatarPreset }), modeUsed: owner.mode,
  }
  const durationMs = Date.now() - startedAtMs
  if (typeof result === 'string') {
    const timeout = task.terminationReason === 'timeout'
    const message = timeout ? notice('**[Background task timed out · {id}]**\n\n{body}', { id: task.id, body: result })
      : notice('**[Background task failed · {id}]**\n\n{body}', { id: task.id, body: result })
    return {
      ...sender, durationMs, status: timeout ? 'aborted' : 'error', error: result,
      ...(timeout && { abortedReason: 'timeout' as const }),
      notice: message, text: formatNotice(message),
    }
  }
  const reviewer = task.acceptance?.reviewer
  const trace = result.contextTrace
  const message = deliveryNotice(task, result.text)
  const delivery = taskDelivery(task, result.text, tasks)
  return {
    ...sender, status: 'done', sharedDecisionRefs, delivery,
    ...(reviewer && { reviewTaskId: task.id, reviewerBotId: reviewer.id }),
    ...(reviewer && task.acceptance?.plan?.scope === 'limited' && { reviewLimited: true }),
    ...(delivery.kind !== 'report' && requester && requester.id !== owner.id && { replyToBotId: requester.id, replyToBotName: requester.name }),
    mentionedBotNames: result.handoffTargets?.map(b => b.name),
    notice: message, text: formatNotice(message),
    changes: result.changes, reasoning: result.reasoning, steps: result.steps,
    durationMs: result.durationMs ?? durationMs, modelUsed: result.modelUsed, usage: result.usage,
    ...(trace && (trace.memoryGap || trace.loadedMemories.length || trace.loadedSkills.length) && { contextTrace: trace }),
  }
}

// A terminal task retains its winning lease. Bind the receipt to that exact result and destination.
export function taskMessageId(task: CollabTaskRecord) {
  return 'msg-' + createHash('sha256').update(JSON.stringify([
    task.conversationId, task.sessionId, task.chainId, task.id, task.runnerId, task.completedAtMs,
  ])).digest('hex')
}

export type TaskMessage = (task: CollabTaskRecord) => MessageInput

export function queueTaskDelivery(db: DatabaseSync, task: CollabTaskRecord, message?: TaskMessage) {
  if (!message || task.postResultToConversation === false || task.kind === 'studio') return
  db.prepare('INSERT INTO pending_task_deliveries (task_id, payload) VALUES (?, ?)')
    .run(task.id, JSON.stringify({ ...message(task), id: taskMessageId(task) }))
}

function canDeliver(store: CeteStore, task: CollabTaskRecord, message: MessageInput) {
  if (task.postResultToConversation === false || task.kind === 'studio' ||
      (task.status !== 'completed' && task.status !== 'failed') ||
      message.id !== taskMessageId(task) || message.role !== 'bot' || message.senderId !== task.ownerId) return false
  const bots = store.listBots()
  const target = bots.find(b => b.id === task.conversationId)
  const member = (id: string) => bots.some(b => b.id === id && b.kind === 'bot') &&
    (target?.kind !== 'room' || target.memberIds.includes(id))
  if (!target || !member(task.ownerId) || (message.reviewerBotId && !member(message.reviewerBotId))) return false
  try {
    store.resolveSessionId(task.conversationId, task.sessionId, true)
    return true
  } catch (error) {
    if (error instanceof CeteError && (error.code === 'CETE_NOT_FOUND' || error.code === 'CETE_MESSAGE_CONFLICT')) return false
    throw error
  }
}

export function retryTaskDeliveries(tasks: CeteTaskInboxService, store: CeteStore, taskId?: string) {
  const db = tasks.database
  const pending = taskId ? [{ task_id: taskId }] :
    db.prepare('SELECT task_id FROM pending_task_deliveries ORDER BY rowid').all()
  for (const row of pending) {
    const id = String(row.task_id)
    try {
      // Match the user outbox's lock order. A crash after the history commit rolls
      // back the acknowledgement, so another host will retry with the same ID.
      store.withMessageDelivery(append => tasks.transaction(() => {
        const queued = db.prepare('SELECT payload FROM pending_task_deliveries WHERE task_id=?').get(id)
        if (!queued) return
        const task = tasks.getTask(id, true)
        const msg = JSON.parse(String(queued.payload)) as MessageInput & { id: string }
        if (task && canDeliver(store, task, msg) && tasks.canReuseResult(id, task.conversationId)) {
          append(historyTarget(task.conversationId, task.sessionId), msg, task.requestMessageId)
        }
        db.prepare('DELETE FROM pending_task_deliveries WHERE task_id=?').run(id)
      }))
    } catch (error) { reportTaskError('conversation delivery failed', error, id) }
  }
}
