import { redactSecrets } from '@cete/contracts/secret-patterns.ts'
import type { BotRecord, CollabTaskRecord, TaskDecision } from '@cete/contracts/types.ts'
import { reviewWorkspace } from '../context/workspace.ts'
import { CeteError } from '../errors.ts'
import type { CeteStore } from '../store.ts'
import { validReworkLimit } from './acceptance.ts'
import type { DispatchTaskInput } from './continuation.ts'
import type { CeteTaskInboxService } from './service.ts'

export function canRequestDecision(task: CollabTaskRecord) {
  return task.kind === 'work' && task.notifyBotId && task.notifyBotId === task.requesterId &&
    task.notifyBotId !== task.ownerId && !!task.chainId && task.postResultToConversation !== false
}

// Each event belongs to one attempt. Unrelated branches can keep working while
// its requester decides. Prefer the normal close-out if all work is already done.
export function nextDecision(stages: CollabTaskRecord[], hopLimit: number): DispatchTaskInput | undefined {
  if (stages.some(t => t.status === 'cancelled' ||
    (t.kind === 'decision' && ['pending', 'running', 'paused'].includes(t.status)))) return
  for (const source of stages) {
    if (!canRequestDecision(source) || !source.notifyBotId) continue
    const reason = source.status === 'paused' ? source.needsDecision :
      source.status === 'completed' && source.decision ? 'choice' : undefined
    const hopCount = (source.hopCount ?? 0) + 1
    const attempt = source.attempt ?? 0
    if (!reason || hopCount >= hopLimit ||
      stages.some(t => t.decisionFor?.taskId === source.id && t.decisionFor.attempt === attempt)) continue
    const decisionFor: TaskDecision = { taskId: source.id, attempt, reason }
    const issue = reason === 'choice' ? source.decision : source.acceptance?.reviews?.at(-1)?.reason
    const objective = [
      '[Interim team decision] Other work may still be running. Resolve this issue for the team. Do not announce final delivery.',
      JSON.stringify({ ...decisionFor, author: source.ownerName, assignment: redactSecrets(source.objective).slice(0, 2400),
        issue: issue && redactSecrets(issue).slice(0, 1200) }),
      reason === 'choice' ? 'Assess the result, resolve disagreements and assign the next work if needed.' :
        'If safe, use cete_delegate_async with retryOf set to this exact taskId and the same author. Its constraints stay in force. Explain the next step in objective. Otherwise explain the blocker. Do not duplicate or bypass the assignment.',
      reason === 'evidence' && 'The draft is sealed. First assign an independent check to another member, then pass the new task ID in dependsOnTaskIds on retryOf to review the same draft with that evidence.',
      reason === 'revision' && 'Assess the objection independently before requesting another revision. State how to check it.',
      reason === 'retry' && 'Execution stopped before any known side effects. Check whether retrying is useful. No commands on recovery.',
    ].filter(Boolean).join('\n')
    return {
      kind: 'decision', decisionFor, objective, ownerIdOrName: source.notifyBotId,
      requestMessageId: source.requestMessageId, parentTaskId: source.id, chainId: source.chainId,
      requesterId: source.ownerId, requesterName: source.ownerName, hopCount, deferStart: true,
      conversationId: source.conversationId, sessionId: source.sessionId, conversationName: source.conversationName,
      dependsOnTaskIds: reason === 'choice' ? [source.id] : undefined,
      postResultToConversation: true,
    }
  }
}

function invalid(): never {
  throw new CeteError('Recovery requires the current decision, original assignment and valid evidence in this room.', 'CETE_INVALID_ARGS')
}

// Re-open the stable assignment in place. The current lead's lease and the
// exact paused attempt prevent stale, cross-session and duplicate resolutions.
export function resumeAssignment(tasks: CeteTaskInboxService, store: CeteStore, room: BotRecord | undefined,
  owner: BotRecord, input: DispatchTaskInput): CollabTaskRecord {
  return tasks.transaction(() => {
    const parent = input.parentTaskId && tasks.getTask(input.parentTaskId)
    const source = input.retryOf && tasks.getTask(input.retryOf)
    if (!parent || !source || !room || parent.kind !== 'decision' || parent.status !== 'running' ||
      !input.parentRunner || input.parentRunner !== parent.runnerId || (parent.leaseExpiresAtMs ?? 0) <= Date.now() ||
      parent.inspectOnly || parent.ownerId !== input.requesterId || !room.memberIds.includes(parent.ownerId) ||
      source.status !== 'paused' || !source.needsDecision || !canRequestDecision(source) || source.question ||
      parent.decisionFor?.taskId !== source.id || parent.decisionFor.attempt !== source.attempt ||
      parent.decisionFor.reason !== source.needsDecision || source.ownerId !== owner.id ||
      source.requesterId !== parent.ownerId || source.conversationId !== parent.conversationId ||
      source.sessionId !== parent.sessionId || source.chainId !== parent.chainId || source.chainId !== input.chainId ||
      source.requestMessageId !== parent.requestMessageId || source.requestMessageId !== input.requestMessageId ||
      input.reviewReworks !== undefined || input.firstLineChoices?.length || tasks.cancelledRun(source)) invalid()
    const acceptance = source.acceptance
    if (acceptance?.checks?.command || acceptance?.checks?.projectCommand ||
      (acceptance?.workspace && reviewWorkspace(store, owner, room, source.sessionId) !== acceptance.workspace)) invalid()
    if (input.reviewerId && input.reviewerId !== acceptance?.reviewer?.id) {
      const reviewer = store.getBot(input.reviewerId)
      if (!acceptance?.adaptive || !reviewer || !acceptance.reviewer) invalid()
      acceptance.reviewer = { id: reviewer.id, name: reviewer.name }
    }
    if (acceptance?.reviewer && !room.memberIds.includes(acceptance.reviewer.id)) invalid()
    const extra = input.dependsOnTaskIds ?? []
    if (source.needsDecision === 'evidence') {
      if (!extra.length || !acceptance || source.reviewPhase !== 'review') invalid()
      acceptance.evidenceTaskIds = [...new Set(extra)]
    }
    for (const id of extra) {
      const evidence = tasks.getTask(id, true)
      // A fresh sibling with settled prerequisites cannot depend on the paused branch.
      if (!evidence || evidence.kind !== 'work' || evidence.parentTaskId !== parent.id ||
          evidence.chainId !== source.chainId || evidence.requesterId !== parent.ownerId ||
          evidence.requestMessageId !== source.requestMessageId || evidence.postResultToConversation === false ||
          evidence.ownerId === source.ownerId || evidence.ownerId === acceptance?.reviewer?.id ||
          !room.memberIds.includes(evidence.ownerId) || !tasks.evaluateDependencies(evidence).ready ||
          !tasks.canReuseResult(id, source.conversationId)) invalid()
    }
    const dependencies = [...new Set([...(source.dependsOnTaskIds ?? []), ...extra])]
    const deps = tasks.evaluateDependencies({ ...source, dependsOnTaskIds: dependencies })
    if (deps.blockers) invalid()
    if (source.needsDecision === 'revision') {
      const review = acceptance?.reviews?.at(-1)
      if (!acceptance?.adaptive || !review || !validReworkLimit(acceptance.maxReworks + 1)) invalid()
      acceptance.maxReworks++
      acceptance.reworks.push({ atMs: Date.now(), reason: review.reason })
    }
    source.hopCount = (parent.hopCount ?? 0) + 1
    const note = '\n[Requester suggestion, subject to original requirements]\n' + redactSecrets(input.objective).slice(0, 2000)
    return tasks.runs.resumeFromDecision(source, dependencies, deps.ready, note) ?? invalid()
  })
}
