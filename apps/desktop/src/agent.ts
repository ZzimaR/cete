import { EventEmitter } from 'node:events'
import { workspaceScope, type FolderGrants } from './workspace.ts'
import type { Block, Call, DeepSeek, Input, Message } from './deepseek.ts'
import { workspaceTools, type Approve, type Execution, type Tool } from './files.ts'

type Policy = 'read-only' | 'workspace-write'
type Middleware = (exec: Execution, next: () => Promise<unknown>) => Promise<unknown>
interface AgentOptions {
  sessionId: string
  meta: { cwd: string; ceteWorkspace?: FolderGrants }
  agentOptions: Omit<Input, 'messages'>
  signal: AbortSignal
  setup: (ctx: unknown) => Promise<void>
}

export const permissions = {
  names: ['read-only', 'workspace-write'],
  resolve: (sandbox: Policy) => ({ sandbox, approval: 'ask' }),
  set: (session: { policy: Policy }, policy: Policy) => { session.policy = policy },
  current: (session: { policy: Policy }) => session.policy,
}

/** A local tool loop. Each invocation gets fresh bindings, middleware, abort signal and policy. */
export function localAgents(llm: DeepSeek, approve: Approve, limit: () => number,
  options: { tools?: Tool[]; profile?: () => string } = {}) {
  return { async create({ sessionId, meta, agentOptions, signal, setup }: AgentOptions) {
    const session = { policy: 'workspace-write' as Policy }
    const abort = new AbortController()
    const active = AbortSignal.any([signal, abort.signal])
    const events = new EventEmitter()
    const rules: Middleware[] = []
    const prompts: string[] = []
    const registry = new Map<string, Tool>()
    const denied = new Set<string>()
    const scope = workspaceScope(meta.cwd, options.profile?.(), meta.ceteWorkspace)
    const allowed = (name: string) => !denied.has(name) && !(name === 'git_diff' && denied.has('read')) &&
      (!['write', 'edit'].includes(name) || (scope.canWrite && session.policy === 'workspace-write'))
    const tools = {
      register(tool: Tool) {
        registry.set(tool.name, tool)
        return () => registry.delete(tool.name)
      },
      restrict: ({ deny }: { deny: string[] }) => {
        for (const key of deny) denied.add(key)
        return () => {}
      },
      getAll: () => [...registry.values()].filter(t => allowed(t.name)),
    }
    for (const tool of workspaceTools(scope, approve, () => session.policy === 'workspace-write')) tools.register(tool)
    for (const tool of options.tools ?? []) tools.register(tool)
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
        if (name === 'tools/execute') rules.push(fn as unknown as Middleware)
        else events.on(name, fn)
        return () => events.off(name, fn)
      },
    }
    prompts.push('[Workspace folders] Relative paths use the primary folder. For other folders use absolute paths. The most specific folder controls access. Never bypass approval or role restrictions.\n' + scope.description)
    await setup(ctx)
    const emit = (type: string, data: unknown) => events.emit('session/event', session, { type, data })
    const messages: Message[] = []
    const pending: Message[] = []
    const invoke = async (call: Call) => {
      emit('tool/call', { name: call.name, arguments: call.arguments, callId: call.id })
      let text: string
      let failed = false
      try {
        const tool = registry.get(call.name)
        if (!tool || !allowed(call.name)) throw Error('未授权的工具。')
        const args = JSON.parse(call.arguments || '{}')
        if (!args || typeof args !== 'object' || Array.isArray(args)) throw Error('无效的工具参数。')
        const exec = { name: call.name, callId: call.id, arguments: args, signal: active, agent: { id: sessionId } }
        const run = (i: number): Promise<unknown> => {
          active.throwIfAborted()
          const check = rules[i]
          return check ? check(exec, () => run(i + 1)) : tool.execute(args, exec)
        }
        const result = await run(0)
        text = tool.output ? tool.output.render(args, result).map(b => b.text).join('\n') : String(result)
      } catch (error) {
        active.throwIfAborted()
        failed = true
        text = error instanceof Error ? error.message : 'Tool failed'
      }
      const message = { role: 'tool' as const, toolCallId: call.id, isError: failed,
        content: [{ type: 'text' as const, text: text.slice(0, 60000) || '(empty)' }] }
      emit('tool/result', { message })
      messages.push(message)
    }
    async function execute() {
      const max = limit()
      for (let i = 0; i <= max; i++) {
        active.throwIfAborted()
        messages.push(...pending.splice(0))
        const toolsForStep = i < max ? tools.getAll() : []
        const frame = (value: unknown) => events.emit('agent/assistant-stream', { frame: value })
        frame({ type: 'start' })
        let text = '', thinking = ''
        let usage
        const calls: Call[] = []
        for await (const chunk of llm.stream({
          ...agentOptions, system: prompts.join('\n'), messages, tools: toolsForStep, signal: active,
        })) {
          frame({ type: 'chunk', chunk })
          if (chunk.type === 'text-delta') text += chunk.text
          if (chunk.type === 'reasoning-delta') thinking += chunk.text
          if (chunk.type === 'usage') usage = chunk.usage
          if (chunk.type === 'block-end') calls.push(chunk.block)
          if (chunk.type === 'finish' && chunk.reason.kind === 'max-tokens') throw Error('模型达到输出上限。')
        }
        const content: Block[] = []
        if (thinking) content.push({ type: 'reasoning', text: thinking })
        if (text) content.push({ type: 'text', text })
        content.push(...calls)
        const message: Message = { role: 'assistant', content }
        messages.push(message)
        emit('assistant/message', { message, usage })
        if (!calls.length && !pending.length) {
          if (!text) throw Error('模型没有返回文本。')
          emit('turn/end', { reason: { kind: 'stop' } })
          return
        }
        if (i === max || calls.length > 16) throw Error('已达到工具调用上限。')
        for (const call of calls) await invoke(call)
      }
    }
    const agent = {
      id: sessionId, ctx, session,
      followup: (message: Message) => pending.push(message),
      steer: (message: Message) => pending.push(message),
      cancel: () => abort.abort(),
      whenIdle: execute,
    }
    return { agent, dispose: () => { abort.abort(); events.removeAllListeners() } }
  } }
}
