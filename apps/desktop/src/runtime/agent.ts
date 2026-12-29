import { desktopPolicies } from '@cete/contracts/desktop.ts'
import { redactSecrets } from '@cete/contracts/secret-patterns.ts'
import { createTurnRunner } from '@cete/core/runtime/agent.ts'
import { createToolRegistry } from '@cete/core/tools/registry.ts'
import type { Input, ModelStream } from '@cete/core/runtime/model.ts'
import type { ToolMiddleware } from '@cete/core/runtime/tool-execution.ts'
import type { AgentPermissionPreset } from '@cete/contracts/types.ts'
import { EventEmitter } from 'node:events'
import { workspaceScope, type FolderGrants } from './workspace.ts'
import { workspaceTools, type Approve, type Tool } from './files.ts'
import { searchTools } from './search.ts'

/** Only explicitly enabled host tools are exposed to local agent turns. */
export function desktopTool(tool: Tool, approve: Approve): Tool | undefined {
  if (tool.name === 'cete_bot_list' || tool.name === 'cete_history') return tool
  if (tool.name !== 'cete_bot_manage') return
  // The host deadline covers the store operation alone. Human approval uses the turn's cancellation signal.
  return { ...tool, timeoutMs: undefined, description: 'Create or update a Cete bot or team. Use default model and managed workspace.',
    async execute(args, exec) {
      if (!['create', 'update'].includes(String(args.action)) || args.cwd !== undefined || args.extraCwds !== undefined ||
          args.workspaceWriteCwds !== undefined || args.model || args.provider) throw Error('请在角色编辑器中执行此操作。')
      const detail = redactSecrets(JSON.stringify(args, null, 2))
      if (detail.length > 2400) throw Error('请在角色编辑器中确认较长的配置。')
      if (!await approve({
        hostSessionId: exec.agent.id, callId: exec.callId, tool: 'cete_bot_manage', kind: 'roster', detail,
      }, exec.signal)) throw Error('用户未批准本次操作。')
      exec.signal.throwIfAborted()
      exec.assertAuthorized?.()
      return tool.execute(args, exec)
    },
  }
}

type Policy = typeof desktopPolicies[number]
interface AgentOptions {
  sessionId: string
  meta: { cwd: string; ceteWorkspace?: FolderGrants; cetePermission?: AgentPermissionPreset }
  agentOptions: Omit<Input, 'messages'>
  signal: AbortSignal
  setup: (ctx: unknown) => Promise<void>
}

export const permissions = {
  names: desktopPolicies,
  resolve: (sandbox: Policy) => ({ sandbox, approval: 'ask' }),
  set: (session: { policy: Policy }, policy: Policy) => { session.policy = policy },
  current: (session: { policy: Policy }) => session.policy,
}

interface LocalAgentOptions {
  /** Path of the bundled ripgrep binary. Without it the search tools are left out. */
  ripgrep?: string
  tools?: Tool[]
  profile?: () => string
  extensions?: () => Tool[]
  allowExtension?: (roleId: string, toolName: string) => boolean
}

/** Bind Desktop workspace, permission and approval services for one turn. */
export function localAgents(llm: ModelStream, approve: Approve, limit: () => number, options: LocalAgentOptions = {}) {
  return { async create({ sessionId, meta, agentOptions, signal, setup }: AgentOptions) {
    signal.throwIfAborted()
    const session: { policy: Policy } = { policy: meta.cetePermission === 'read-only' ? 'read-only' : 'workspace-write' }
    const abort = new AbortController()
    const active = AbortSignal.any([signal, abort.signal])
    const events = new EventEmitter()
    const rules: ToolMiddleware[] = []
    const prompts: string[] = []
    const grants = meta.ceteWorkspace
    const scope = workspaceScope(meta.cwd, options.profile?.(), grants)
    const tools = createToolRegistry((name, denied) => {
      if (name === 'git_diff' || name === 'grep') return !denied.has('read')
      if (name === 'write' || name === 'edit') return scope.canWrite && session.policy === 'workspace-write'
      if (name.startsWith('ext_')) {
        return meta.cetePermission !== 'read-only' && session.policy === 'workspace-write' && scope.canWrite &&
          !!grants?.roleId && grants.current?.() === true &&
          options.allowExtension?.(grants.roleId, name) === true
      }
      return true
    })
    const bindings: Record<string, unknown> = {
      tools,
      fs: { resolve: (path: string) => {
        const displayPath = scope.resolveFile(path).path
        return { displayPath, targetKey: process.platform === 'win32' ? displayPath.toLowerCase() : displayPath }
      } },
      systemPrompt: { section: ({ text }: { text: string }) => { prompts.push(text); return () => {} } },
    }
    const ctx = {
      get: (name: string) => bindings[name],
      on: (name: string, fn: (...args: unknown[]) => void) => {
        active.throwIfAborted()
        if (name === 'tools/execute') {
          const middleware: ToolMiddleware = (exec, next) => (fn as unknown as ToolMiddleware)(exec, next)
          rules.push(middleware)
          return () => {
            const index = rules.indexOf(middleware)
            if (index !== -1) rules.splice(index, 1)
          }
        }
        events.on(name, fn)
        return () => events.off(name, fn)
      },
    }
    const dispose = () => {
      abort.abort()
      tools.dispose()
      events.removeAllListeners()
      rules.length = prompts.length = 0
    }
    try {
      for (const tool of workspaceTools(scope, approve, () => session.policy === 'workspace-write')) tools.register(tool)
      if (options.ripgrep) for (const tool of searchTools(scope, options.ripgrep)) tools.register(tool)
      for (const tool of options.tools ?? []) tools.register(tool)
      for (const tool of options.extensions?.() ?? []) {
        if (!tool.name.startsWith('ext_')) throw Error(`Invalid extension tool name: ${tool.name}`)
        tools.register(tool)
      }
      prompts.push('[Workspace folders] Relative paths use the primary folder. For other folders use absolute paths. The most specific folder controls access. Never bypass approval or role restrictions.\n' + scope.description)
      await setup(ctx)
      active.throwIfAborted()
    } catch (error) {
      dispose()
      throw error
    }
    const turn = createTurnRunner({
      model: llm, agentOptions, sessionId, signal: active, tools, maxToolSteps: limit,
      systemPrompt: () => prompts.join('\n'), middleware: () => [...rules],
      frame: frame => events.emit('agent/assistant-stream', { frame }),
      emit: (type, data) => events.emit('session/event', session, { type, data }),
    })
    return { agent: { id: sessionId, ctx, session, ...turn, cancel: () => abort.abort() }, dispose }
  } }
}
