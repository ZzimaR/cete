import type { BotRecord, CollabTaskRecord, ToolStep } from '@cete/contracts/types.ts'
import { CeteError } from '../errors.ts'
import type { ResolvedCeteConfig } from '../config.ts'
import type { CollaborationContext } from '../tasks/executor.ts'
import { validReworkLimit } from '../tasks/acceptance.ts'
import { askUserTool, CONSULTATION_TOOL_NAME, delegationTool, handoffTool, taskStatusTool } from './tool-schemas.ts'

export const MAX_DM_DEPTH = 3

// Background tasks outlive the turn and cannot inherit its temporary command restriction.
export function delegationBlock(bot: BotRecord, context: CollaborationContext) {
  if (context.noShell) return 'Async delegation is unavailable when the user has ruled out commands for this turn.'
  if (context.reviewOnly) return '只读复核不能重新派发任务。'
  if (context.privateConsultation || bot.deniedTools?.includes(delegationTool.name)) {
    return 'Private consultations cannot spawn independent background tasks.'
  }
}

/** Eligibility when advertising tools. The collaboration service checks access again at dispatch. */
export function collaborationToolAccess(
  mode: 'agent' | 'chat',
  bot: BotRecord,
  context: CollaborationContext | undefined,
  dmStack: readonly string[],
) {
  const peers = context?.peers.filter(peer => peer.kind === 'bot' && peer.id !== bot.id && !dmStack.includes(peer.id)) ?? []
  const denied = bot.deniedTools ?? []
  const consult = peers.length > 0 && dmStack.length < MAX_DM_DEPTH &&
    (context?.dmBudget.remaining ?? 0) > 0 && !denied.includes(CONSULTATION_TOOL_NAME)
  const canReadStatus = !denied.includes(taskStatusTool.name)
  return {
    peers,
    consult,
    delegate: consult && !!context && !delegationBlock(bot, context),
    readAssignedTasks: Boolean(context?.taskReadIds?.length) && canReadStatus,
    browseTaskStatus: consult && !context?.privateConsultation && !context?.freshEvidence && !context?.skipStatusPolling && canReadStatus,
    // Chat receives the public handoff and question grants from its caller.
    handoff: Boolean(context?.room && context.allowHandoff) && (mode === 'chat' || peers.length > 0 && !denied.includes(handoffTool.name)),
    askUser: mode === 'chat' || !denied.includes(askUserTool.name),
  }
}

export interface DelegationOptions {
  retryOf?: string
  decision?: string
  reviewer?: string
  reviewReworks?: number
  dependsOnTaskIds?: string[]
  autoNotifyMe?: boolean
  inspectOnly?: boolean
  firstLineChoices?: string[]
}

export function validateTaskConstraints({ inspectOnly, dependsOnTaskIds }: { inspectOnly?: unknown; dependsOnTaskIds?: unknown }) {
  if (inspectOnly !== undefined && typeof inspectOnly !== 'boolean') {
    throw new CeteError('inspectOnly must be a boolean.', 'CETE_INVALID_ARGS')
  }
  if (dependsOnTaskIds !== undefined && (!Array.isArray(dependsOnTaskIds) ||
      dependsOnTaskIds.some(id => typeof id !== 'string' || !id.trim()))) {
    throw new CeteError('dependsOnTaskIds must be an array of non-empty task IDs.', 'CETE_INVALID_ARGS')
  }
}

export function delegationOptions(args: Record<string, unknown>): DelegationOptions {
  const { decision, retryOf } = args
  if (decision !== undefined && (typeof decision !== 'string' || !decision.trim() || args.autoNotifyMe === false || retryOf !== undefined)) {
    throw new CeteError('A decision needs a question and automatic notification on a new assignment.', 'CETE_INVALID_ARGS')
  }
  if (retryOf !== undefined && (typeof retryOf !== 'string' || !retryOf.trim())) {
    throw new CeteError('retryOf must be a task ID.', 'CETE_INVALID_ARGS')
  }
  const { dependsOnTaskIds, autoNotifyMe, inspectOnly, firstLineChoices, reviewer, reviewReworks } = args
  validateTaskConstraints(args)
  if (reviewer !== undefined && (typeof reviewer !== 'string' || !reviewer.trim())) {
    throw new CeteError('A reviewer must be a room member name or ID.', 'CETE_INVALID_ARGS')
  }
  if (reviewReworks !== undefined && (!reviewer || !validReworkLimit(reviewReworks))) {
    throw new CeteError('Set reviewReworks only with a reviewer, using an integer from 0 to 3.', 'CETE_INVALID_ARGS')
  }
  if (firstLineChoices !== undefined && (!Array.isArray(firstLineChoices) || firstLineChoices.some(s => typeof s !== 'string'))) {
    throw new CeteError('firstLineChoices must be an array of strings.', 'CETE_INVALID_ARGS')
  }
  return {
    decision: decision?.trim(),
    retryOf: retryOf?.trim(),
    reviewer,
    reviewReworks,
    dependsOnTaskIds: dependsOnTaskIds as string[] | undefined,
    autoNotifyMe: typeof autoNotifyMe === 'boolean' ? autoNotifyMe : undefined,
    inspectOnly: inspectOnly === true,
    // An empty model-tool list means unrestricted. Explicit API values are checked at dispatch.
    firstLineChoices: firstLineChoices?.length ? firstLineChoices : undefined,
  }
}

export interface CollaborationTurnTools {
  hasTaskHistory(context: CollaborationContext): boolean
  executeDelegateAsync(
    senderBot: BotRecord,
    rawTargetInput: string,
    rawObjectiveInput: string,
    collabContext: CollaborationContext,
    options?: DelegationOptions,
  ): CollabTaskRecord
  queryTaskStatusSummary(rawTaskId: string, collabContext: CollaborationContext, field?: unknown, offset?: unknown, query?: unknown): string
  executeRoomHandoff(
    senderBot: BotRecord,
    rawTargetInput: string,
    rawReasonInput: string,
    collabContext: CollaborationContext,
  ): { targetId: string; targetName: string; reason: string }
  executeTeammateDm(
    senderBot: BotRecord,
    rawTargetInput: string,
    rawMessageInput: string,
    collabContext: CollaborationContext,
    cfg: ResolvedCeteConfig,
    signal: AbortSignal,
    dmCallStack: string[],
  ): Promise<{ targetId: string; targetName: string; reply: string; reasoning?: string; steps?: ToolStep[] }>
}
