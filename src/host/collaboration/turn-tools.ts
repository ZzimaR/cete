import type { SessionId } from '@deepseek-ai/dsh-session'
import type { BotRecord, CollabTaskRecord, ToolStep } from '../../shared/types.ts'
import type { ResolvedCeteConfig } from '../config.ts'
import type { CollaborationContext } from '../tasks/executor.ts'

export const MAX_DM_DEPTH = 3

export interface CollaborationTurnTools {
  executeDelegateAsync(
    senderBot: BotRecord,
    rawTargetInput: string,
    rawObjectiveInput: string,
    collabContext: CollaborationContext,
    options?: { dependsOnTaskIds?: string[]; autoNotifyMe?: boolean },
  ): CollabTaskRecord
  queryTaskStatusSummary(rawTaskId: string, collabContext: CollaborationContext): string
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
