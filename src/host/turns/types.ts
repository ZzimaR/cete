import type { MessageUsage, PublicAttachment, ToolStep } from '../../shared/types.ts'

export interface TurnStreamCallbacks {
  onReasoningDelta?: (delta: string) => void
  onTextDelta?: (delta: string) => void
  onToolCall?: (step: ToolStep) => void
  onToolResult?: (step: ToolStep, errorCode?: string) => void
}

export interface TurnOutput {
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
