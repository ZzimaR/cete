import type { ToolDefinition } from './tools/index.ts'
import type { ApprovalDesk } from './approvals.ts'
import type { TurnMessageFactory, JobId, SessionId } from './turns/protocol.ts'

export interface ToolInfo { name: string; description?: string }

export interface AgentPreset {
  id: string
  mount(ctx: AgentContext): Promise<unknown>
}

export interface AgentPresets {
  resolveDefault(): Promise<AgentPreset | undefined>
  listTools(): Promise<readonly ToolInfo[]>
}

/** Services used by a runtime, supplied once per host. */
export interface Context {
  version?: string
  get(key: string): unknown
  tools: { register(tool: ToolDefinition): () => void }
  messageFactory?: TurnMessageFactory
  adaptTool?: (tool: ToolDefinition) => ToolDefinition
  agentPresets?: AgentPresets
  bindApprovals?: (context: AgentContext, approvals: ApprovalDesk, sessionId: string,
    signal: AbortSignal, callArguments: ReadonlyMap<string, string>) => void
  canUseTool?: (roleId: string, name: string, readOnly: boolean) => boolean
}

export interface AgentContext extends Context {
  on(event: 'tools/execute', handler: (execution: {
    name: string
    callId: string
    arguments: Record<string, unknown>
    signal: AbortSignal
    agent: { id: string }
  }, next: () => Promise<unknown>) => Promise<unknown>): () => void
}

interface JobProgress {
  updateProgress(message: string): void
  append(text: string, options: { channel: 'stdout' | 'stderr' }): void
}

export interface BackgroundJobs {
  start(job: {
    kind: 'cete'
    label: string
    owner?: SessionId
    run(handle: JobProgress): {
      cancel(reason?: string): void
      done: Promise<{ status: 'completed'; result: string } | { status: 'killed' | 'failed'; detail: string }>
    }
  }): JobId
}

export function safeGetService<T>(ctx: Context, key: string): T | undefined {
  try {
    return ctx.get(key) as T | undefined
  } catch {
    return undefined
  }
}
