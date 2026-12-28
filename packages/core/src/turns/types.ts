import type { DiscardedOutput, MessageUsage, PublicAttachment, RetryNotice, ToolStep } from '@cete/contracts/types.ts'

export interface TurnStreamCallbacks {
  onChanges?: (changes: NonNullable<TurnOutput['changes']>) => void
  onReasoningDelta?: (delta: string) => void
  onTextDelta?: (delta: string) => void
  /** Keep the turn alive while it waits for the user. */
  onWaiting?: () => void
  /** The model request failed and will be repeated. Take back what it had streamed. */
  onRetry?: (notice: RetryNotice, discarded: DiscardedOutput) => void
  onToolCall?: (step: ToolStep) => void
  onToolResult?: (step: ToolStep, errorCode?: string) => void
}

export interface TurnOutput {
  changes?: import('@cete/contracts/types.ts').FileChange[]
  text: string
  reasoning?: string
  steps?: ToolStep[]
  invokedSkillIds?: string[]
  modelUsed: string
  usage?: MessageUsage
}

export interface ChatHistoryItem {
  role: 'user' | 'assistant'
  content: string
  images?: PublicAttachment[]
}
