import type { ToolSchema } from '../tools/index.ts'
import type { ToolCallBlock } from '../turns/protocol.ts'
import type { ProviderUsage } from '../turns/telemetry.ts'
import type { RetryNotice } from '@cete/contracts/types.ts'

export type Call = ToolCallBlock
export type Block = Call | { type: 'text' | 'reasoning'; text: string } | { type: 'image'; attachment: { url: string } }
export type Message = { role: 'user' | 'assistant' | 'tool' | 'system'; content: Block[]; toolCallId?: string; isError?: boolean }

export interface Input {
  model: string
  provider?: string
  system?: string
  messages: Message[]
  tools?: ToolSchema[]
  signal?: AbortSignal
  reasoningEffort?: string
  fast?: boolean
  maxTokens?: number
  temperature?: number
}

export type Chunk =
  | { type: 'text-delta' | 'reasoning-delta'; text: string; index?: number }
  | { type: 'block-end'; block: Block; index?: number }
  | { type: 'usage'; usage: ProviderUsage }
  /** The request starts over. Drop everything received since it was first sent. */
  | { type: 'retry'; notice: RetryNotice }
  | { type: 'finish'; reason: { kind: string; failure?: { message?: string } } }

export interface ModelStream {
  stream(input: Input): AsyncIterable<Chunk>
}

const overflow = 'context-overflow'
/** Adapters mark a request the model could not read in full, so the turn can shrink it. */
export const contextOverflow = (message: string) => Error(message, { cause: overflow })
export const isContextOverflow = (error: unknown) => error instanceof Error && error.cause === overflow
