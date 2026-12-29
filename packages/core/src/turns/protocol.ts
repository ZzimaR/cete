import type { ToolSchema } from '../tools/index.ts'
import type { AgentPermissionPreset, RetryNotice } from '@cete/contracts/types.ts'
import type { AgentContext } from '../services.ts'
import type { LocalTurn } from '../runtime/agent.ts'
import type { ProviderUsage } from './telemetry.ts'

export type SessionId = string
export type JobId = string
export type ToolCallId = string

export interface ToolCallBlock {
  type: 'tool-call'
  id: ToolCallId
  name: string
  arguments: string
}

export type ImageMediaType = 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif'

export interface ImageReference {
  attachmentId: string
  mediaType: ImageMediaType
  bytes: number
  width: number
  height: number
  name?: string
}

export type ImageAttachment = ImageReference | { url: string }

export type ContentBlock =
  | { type: 'text'; text: string }
  | { type: 'reasoning'; text: string }
  | { type: 'image'; attachment: ImageAttachment }
  | ToolCallBlock

interface UserMessage {
  readonly role: 'user'
  readonly content: readonly ContentBlock[]
}

export type RequestMessage = UserMessage
  | { readonly role: 'assistant'; readonly content: readonly ContentBlock[] }
  | { readonly role: 'tool'; readonly content: readonly ContentBlock[]; readonly toolCallId: ToolCallId; readonly isError: boolean }

/** Hosts with a persistent message log can inject their own constructors. */
export interface TurnMessageFactory {
  createUserMessage(input: { content: ContentBlock[]; source: { kind: 'user' } }): UserMessage
  createAssistantMessage(input: { content: ContentBlock[]; source: { provider: string; model: string } }): RequestMessage
  createToolResultMessage(input: { content: ContentBlock[]; callId: ToolCallId; isError: boolean }): RequestMessage
  reasoningEffortId(id: string): string
}

export const nativeTurnMessages: TurnMessageFactory = {
  createUserMessage: ({ content }) => ({ role: 'user', content }),
  createAssistantMessage: ({ content }) => ({ role: 'assistant', content }),
  createToolResultMessage: ({ content, callId, isError }) => ({ role: 'tool', content, toolCallId: callId, isError }),
  reasoningEffortId: id => id,
}

interface ModelOptions {
  provider: string
  model: string
  reasoningEffort?: string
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
  context?: { contextWindow?: number }
  reasoning?: { defaultEffort?: string; efforts: readonly { id: string; name: string; description?: string }[] }
}

interface ModelInfo {
  id: string
  provider: string
  name: string
  description?: string
  inputModalities?: readonly string[]
}

export interface LlmRuntime {
  stream(input: ModelRequest): AsyncIterable<StreamChunk>
  listProviders(): readonly { id: string; name: string }[]
  listModels(provider: string): readonly ModelInfo[] | Promise<readonly ModelInfo[]>
  resolveModelInfo?(provider: string, model: string, signal?: AbortSignal): ResolvedModelInfo | Promise<ResolvedModelInfo>
}

interface AgentCreationOptions {
  sessionId: SessionId
  meta: {
    cwd: string
    ceteWorkspace?: {
      role: string
      roleId: string
      room?: string
      managed: boolean
      extraCwds: string[]
      writeCwds: string[]
      current: () => boolean
    }
    cetePermission?: AgentPermissionPreset
    ceteTurn?: LocalTurn
    origin: 'subagent'
    parentSession?: SessionId
    delegationDepth?: number
    agentPreset?: string
  }
  agentOptions: ModelOptions
  signal: AbortSignal
  setup(ctx: AgentContext, scope?: object): Promise<void>
}

export interface Agents {
  create?(options: AgentCreationOptions): Promise<AgentHandle>
  currentInitiator?(): { id?: SessionId } | undefined
}

export interface AgentHandle {
  agent: {
    ctx: {
      on?(event: 'agent/assistant-stream' | 'agent/error' | 'session/event', listener: (...args: unknown[]) => void): () => void
    }
    session: object
    followup(message: UserMessage): void
    whenIdle(): Promise<void>
    cancel(reason: { kind: 'user' }): void
  }
  dispose(): void | Promise<void>
}

export interface JobView {
  id: JobId
  owner?: SessionId
  kind: string
  label: string
  status: string
  startedAt: number
  finishedAt?: number
  detail?: string
  /** Optional on hosts that provide a structured shell outcome. */
  exitCode?: number
}

export interface JobSettledData {
  jobId: JobId
  owner: SessionId
  kind: string
  label: string
  status: string
  startedAt: number
  finishedAt: number
  detail?: string
  toolCall?: { callId: ToolCallId }
  cause: string
  producerReported: boolean
}

export interface JobRegistry {
  get(id: JobId, owner: SessionId): JobView
  wait(id: JobId, timeoutMs: number, owner: SessionId, signal: AbortSignal): Promise<JobView>
}
