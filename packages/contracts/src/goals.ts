import type { StudioKind } from './studios.ts'

/** A room goal is a series of durable, read-only tasks with a separate reviewer. */
export interface GoalChecks {
  mustInclude?: string[]
  minChars?: number
  maxChars?: number
}

export interface GoalStep extends GoalChecks {
  ownerId: string
  reviewerId?: string
  instruction: string
  criterion: string
}

export interface GoalInput extends GoalChecks {
  conversationId: string
  sessionId?: string
  objective: string
  /** Without an explicit plan the first member drafts one. */
  steps?: GoalStep[]
  /** Require this many steps when the plan is generated. */
  planSize?: number
  maxReworks?: number
  maxTurns?: number
  timeoutSec?: number
}

export type GoalPhase = 'plan' | 'work' | 'review'
export type GoalStatus = 'running' | 'paused' | 'completed' | 'cancelled'
export interface GoalAttempt {
  taskId: string
  phase: GoalPhase
  step: number
  ownerId: string
  atMs: number
  outcome?: 'accepted' | 'submitted' | 'rejected' | 'cancelled' | 'failed'
  recoveredAtMs?: number[]
  detail?: string
}

export interface GoalRecord extends GoalInput {
  studio?: StudioKind
  id: string
  status: GoalStatus
  phase: GoalPhase
  members: string[]
  steps: GoalStep[]
  index: number
  currentTaskId?: string
  candidateId?: string
  accepted: { taskId: string; reviewId: string; evidence: string }[]
  attempts: GoalAttempt[]
  maxTurns: number
  maxReworks: number
  timeoutSec: number
  reworks: number
  recoveries: number
  feedback?: string
  guidance?: string
  pauseReason?: 'user' | 'blocked' | 'stalled' | 'budget' | 'timeout' | 'interrupted' | 'failed' | 'invalidated'
  detail?: string
  createdAtMs: number
  updatedAtMs: number
  deadlineMs: number
}

/** Minimum turns to finish from this phase, including the next dispatch. */
export function studioTurnsNeeded(goal: GoalRecord) {
  if (goal.index >= goal.steps.length) return 0
  // Pause cancels active tasks. A retained task settled before the pause and
  // will be consumed on resume. Recovering a running goal still costs a turn.
  const settled = goal.status === 'paused' && goal.currentTaskId
  return (goal.steps.length - goal.index) * 2 - (goal.phase === 'review' ? 1 : 0) - (settled ? 1 : 0)
}

export function studioTurnsLeft(goal: GoalRecord) {
  return goal.maxTurns - goal.attempts.length - goal.recoveries
}
