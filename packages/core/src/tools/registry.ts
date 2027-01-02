import type { ToolSchema } from './index.ts'

const TOOL_NOT_ALLOWED = 'This tool is not allowed.'

export interface LocalToolExecution {
  name: string
  callId: string
  arguments: Record<string, unknown>
  signal: AbortSignal
  agent: { id: string }
  assertAuthorized?: () => void
}

export interface LocalTool extends ToolSchema {
  timeoutMs?: number
  /** Only reads, so it may run beside other reading calls of the same step. */
  concurrent?: boolean
  /** Ask for consent before the call starts. Throw to refuse it. */
  authorize?(args: Record<string, unknown>, context: LocalToolExecution): Promise<void>
  execute(args: Record<string, unknown>, context: LocalToolExecution): Promise<unknown>
  output?: {
    schema?: Record<string, unknown>
    render(args: Record<string, unknown>, result: unknown): { text?: string }[]
  }
}

export function createToolRegistry(allowed: (name: string, denied: ReadonlySet<string>) => boolean) {
  const entries = new Map<string, { tool: LocalTool }>()
  const denied = new Set<string>()
  let disposed = false

  function register(tool: LocalTool) {
    if (disposed) throw Error('Tool registry is disposed.')
    const { name, timeoutMs } = tool
    if (typeof name !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(name)) throw Error(`Invalid tool name: ${name}`)
    if (entries.has(name)) throw Error(`Tool already registered: ${name}`)
    if (timeoutMs !== undefined && (!Number.isFinite(timeoutMs) || timeoutMs <= 0 || timeoutMs > 2_147_483_647)) {
      throw Error(`Invalid timeout for tool: ${name}`)
    }
    const entry = { tool }
    entries.set(name, entry)
    return () => {
      if (entries.get(name) === entry) entries.delete(name)
    }
  }

  function isAllowed(name: string, entry: { tool: LocalTool }) {
    return entries.get(name) === entry && entry.tool.name === name && !denied.has(name) && allowed(name, denied)
  }

  function snapshot() {
    const visible = [...entries].filter(([name, entry]) => isAllowed(name, entry))
    const offered = new Set(visible.map(([name]) => name))
    return {
      tools: visible.map(([, entry]) => entry.tool),
      resolve(name: string) {
        const entry = offered.has(name) ? entries.get(name) : undefined
        if (!entry) throw Error(TOOL_NOT_ALLOWED)
        const assertAuthorized = () => {
          if (!isAllowed(name, entry)) throw Error(TOOL_NOT_ALLOWED)
        }
        return { tool: entry.tool, assertAuthorized }
      },
    }
  }

  return {
    register,
    restrict({ deny }: { deny: readonly string[] }) {
      if (!disposed) for (const name of deny) denied.add(name)
      return () => {}
    },
    /** Whether a tool of this name may run now, for registries that must not allow more than this one. */
    permits: (name: string) => !disposed && !denied.has(name) && allowed(name, denied),
    getAll: () => snapshot().tools,
    snapshot,
    dispose() {
      disposed = true
      entries.clear()
      denied.clear()
    },
  }
}
