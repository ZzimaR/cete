import type { SessionId } from '@deepseek-ai/dsh-session'
import type { BotRecord, CollabTaskRecord, ToolStep } from '../../shared/types.ts'
import { CeteError } from '../errors.ts'
import type { ResolvedCeteConfig } from '../config.ts'
import type { CollaborationContext } from '../tasks/executor.ts'

export const MAX_DM_DEPTH = 3

export interface DelegationOptions {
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
  const { dependsOnTaskIds, autoNotifyMe, inspectOnly, firstLineChoices } = args
  validateTaskConstraints(args)
  if (firstLineChoices !== undefined && (!Array.isArray(firstLineChoices) || firstLineChoices.some(s => typeof s !== 'string'))) {
    throw new CeteError('firstLineChoices must be an array of strings.', 'CETE_INVALID_ARGS')
  }
  return {
    dependsOnTaskIds: dependsOnTaskIds as string[] | undefined,
    autoNotifyMe: typeof autoNotifyMe === 'boolean' ? autoNotifyMe : undefined,
    inspectOnly: inspectOnly === true,
    // An empty model-tool list means unrestricted. Explicit API values are checked at dispatch.
    firstLineChoices: firstLineChoices?.length ? firstLineChoices : undefined,
  }
}

export interface CollaborationTurnTools {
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
    parentSessionId?: SessionId,
    delegationDepth?: number,
  ): Promise<{ targetId: string; targetName: string; reply: string; reasoning?: string; steps?: ToolStep[] }>
}
