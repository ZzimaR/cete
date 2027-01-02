import type { ToolDefinition } from './tools/index.ts'

export interface ToolInfo { name: string; description?: string }

/** Services used by a runtime. The app supplies them once. */
export interface Context {
  version?: string
  get(key: string): unknown
  tools: { register(tool: ToolDefinition): () => void }
  canUseTool?: (roleId: string, name: string, readOnly: boolean) => boolean
  /** External agent runtimes may run their own tools without Cete collaboration. */
  supportsCeteTools?: (provider: string) => boolean
}

/** What one agent turn can reach. */
export interface AgentContext {
  get(key: string): unknown
  on(event: 'tools/execute', handler: (execution: {
    name: string
    callId: string
    arguments: Record<string, unknown>
    signal: AbortSignal
    agent: { id: string }
  }, next: () => Promise<unknown>) => Promise<unknown>): () => void
}

export function safeGetService<T>(ctx: Pick<Context, 'get'>, key: string): T | undefined {
  try {
    return ctx.get(key) as T | undefined
  } catch {
    return undefined
  }
}
