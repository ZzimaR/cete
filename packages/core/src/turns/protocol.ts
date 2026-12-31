import type { ToolSchema } from '../tools/index.ts'
import type { AgentPermissionPreset, RetryNotice } from '@cete/contracts/types.ts'
import type { AgentContext } from '../services.ts'
import type { LocalTurn } from '../runtime/agent.ts'
import type { ProviderUsage } from './telemetry.ts'

export type ToolCallId = string

export interface ToolCallBlock {
  type: 'tool-call'
  id: ToolCallId
  name: string
  arguments: string
}

export type ContentBlock =
  | { type: 'text'; text: string }
  | { type: 'reasoning'; text: string }
  | { type: 'image'; attachment: { url: string } }
  | ToolCallBlock

interface UserMessage {
  readonly role: 'user'
  readonly content: readonly ContentBlock[]
}

export type RequestMessage = UserMessage
  | { readonly role: 'assistant'; readonly content: readonly ContentBlock[] }
  | { readonly role: 'tool'; readonly content: readonly ContentBlock[]; readonly toolCallId: ToolCallId; readonly isError: boolean }

interface ModelOptions {
  provider: string
  model: string
  reasoningEffort?: string
  fast?: boolean
  temperature?: number
  maxTokens?: number
}

interface ModelRequest extends ModelOptions {
  messages: RequestMessage[]
  system?: string
  tools?: ToolSchema[]
  signal: AbortSignal
}

type StreamChunk =
  | { type: 'block-start' }
  | { type: 'text-delta' | 'reasoning-delta'; text: string }
  | { type: 'tool-call-delta'; index: number; id: ToolCallId; name?: string; argumentsDelta: string }
  | { type: 'block-end'; index: number; block: ContentBlock }
  | { type: 'usage'; usage: ProviderUsage }
  | { type: 'retry'; notice: RetryNotice }
  | { type: 'finish'; reason: { kind: string; failure?: { message?: string; code?: string } } }

interface ResolvedModelInfo {
  context?: { contextWindow?: number; compactAt?: number }
  reasoning?: { defaultEffort?: string; efforts: readonly { id: string; name: string; description?: string }[] }
}

interface ModelInfo {
  id: string
  provider: string
  name: string
  description?: string
  fast?: boolean
  fastDefault?: boolean
  inputModalities?: readonly string[]
}

export interface LlmRuntime {
  stream(input: ModelRequest): AsyncIterable<StreamChunk>
  listProviders(): readonly { id: string; name: string }[]
  listModels(provider: string): readonly ModelInfo[] | Promise<readonly ModelInfo[]>
  resolveModelInfo?(provider: string, model: string, signal?: AbortSignal): ResolvedModelInfo | Promise<ResolvedModelInfo>
}

interface AgentCreationOptions {
  sessionId: string
  meta: {
    cwd: string
    ceteWorkspace: {
      cwd: string
      role: string
      roleId: string
      room?: string
      managed: boolean
      extraCwds: string[]
      writeCwds: string[]
      current: () => boolean
    }
    cetePermission?: AgentPermissionPreset
    refreshAccess?: () => (AgentCreationOptions['meta']['ceteWorkspace'] & { permission?: AgentPermissionPreset }) | undefined
    ceteTurn: LocalTurn
  }
  agentOptions: ModelOptions
  signal: AbortSignal
  setup(ctx: AgentContext): Promise<void>
}

export interface Agents {
  create?(options: AgentCreationOptions): Promise<AgentHandle>
}

export interface AgentHandle {
  agent: {
    ctx: {
      on?(event: 'agent/assistant-stream' | 'session/event', listener: (...args: unknown[]) => void): () => void
    }
    session: object
    followup(message: UserMessage): void
    whenIdle(): Promise<void>
    cancel(reason: { kind: 'user' }): void
  }
  dispose(): void | Promise<void>
}
