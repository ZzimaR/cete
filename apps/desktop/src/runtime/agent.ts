import { defaultDesktopPolicy, grantsWrite, type DesktopPolicy } from '@cete/contracts/desktop.ts'
import { redactSecrets } from '@cete/contracts/secret-patterns.ts'
import { createTurnRunner, type LocalTurn } from '@cete/core/runtime/agent.ts'
import { createToolRegistry } from '@cete/core/tools/registry.ts'
import type { Chunk, Input, Message, ModelStream } from '@cete/core/runtime/model.ts'
import type { ToolMiddleware } from '@cete/core/runtime/tool-execution.ts'
import type { AgentPermissionPreset } from '@cete/contracts/types.ts'
import { EventEmitter } from 'node:events'
import { workspaceScope, type FolderGrants } from './workspace.ts'
import { workspaceTools, type Approve, type Tool } from './files.ts'
import { Commands, type CommandRun } from './commands.ts'
import { projectInstructions } from './instructions.ts'
import { searchTools } from './search.ts'
import { commandReport, shellTools, type Shell } from './shell.ts'
import { exploreTools, subagentPrompt, subagentTool, type SubagentKind } from './subagents.ts'
import { desktopApproval, permissionHint } from './policy.ts'
import { todoTool } from './todo.ts'
import { webTools } from './web.ts'
import type { AcpHarnessSpec } from './acp.ts'
import { createAcpTurnRunner } from './acp-agent.ts'

/** Only explicitly enabled host tools are exposed to local agent turns. */
export function desktopTool(tool: Tool, approve: Approve): Tool | undefined {
  if (tool.name === 'cete_bot_list' || tool.name === 'cete_history') return tool
  if (tool.name !== 'cete_bot_manage') return
  // The host deadline covers the store operation alone. Human approval uses the turn's cancellation signal.
  return { ...tool, timeoutMs: undefined,
    async execute(args, exec) {
      if (!['create', 'update'].includes(String(args.action)) || args.cwd !== undefined || args.extraCwds !== undefined ||
          args.workspaceWriteCwds !== undefined || args.model || args.provider) throw Error('Do this in the agent editor.')
      const detail = redactSecrets(JSON.stringify(args, null, 2))
      if (detail.length > 2400) throw Error('Confirm longer settings in the agent editor.')
      if (!await approve({
        hostSessionId: exec.agent.id, callId: exec.callId, tool: 'cete_bot_manage', kind: 'roster', detail,
      }, exec.signal)) throw Error('The user did not approve this action.')
      exec.signal.throwIfAborted()
      exec.assertAuthorized?.()
      return tool.execute(args, exec)
    },
  }
}

interface AgentOptions {
  sessionId: string
  meta: {
    cwd: string; ceteWorkspace?: FolderGrants; cetePermission?: AgentPermissionPreset; ceteTurn?: LocalTurn
    refreshAccess?: () => (FolderGrants & { permission?: AgentPermissionPreset }) | undefined
  }
  agentOptions: Omit<Input, 'messages'>
  signal: AbortSignal
  setup: (ctx: unknown) => Promise<void>
}

interface LocalAgentOptions {
  /** Path of the bundled ripgrep binary. Without it the search tools are left out. */
  ripgrep?: string
  tools?: Tool[]
  profile?: () => string
  extensions?: () => Tool[]
  allowExtension?: (roleId: string, toolName: string) => boolean
  /** Without it, agents have no terminal. */
  terminal?: {
    shell: Shell
    commands: Commands
    /** A background command ended after the reply that started it. */
    onFinished(run: CommandRun): void
  }
  web?: boolean
  /** For agents without a permission of their own. */
  defaultPolicy?: () => DesktopPolicy
  maxSubagents?: () => number
  subagentChanges?: EventTarget
  /** Protocol-first ACP harnesses keyed by provider ID. */
  acp?: {
    harnesses: Record<string, AcpHarnessSpec>
    resolveModelId: (provider: string, model: string, effort?: string) => string
    onContextWindow?: (provider: string, model: string, size: number) => void
    version?: string
  }
}

const KEEP_ALIVE_MS = 20_000
const userMessage = (text: string): Message => ({ role: 'user', content: [{ type: 'text', text }] })
type Registry = ReturnType<typeof createToolRegistry>

/** Only the last words of a turn are kept as the reply, and a model often answers before the work it waits for is done. */
const replyAgain = '\n\n[Your next reply replaces anything you already told the user in this turn, so make it complete on its own.]'

/** What an agent reads when a command it left running has ended. */
export const commandNotice = (run: CommandRun) =>
  `[Background command finished] ${run.input.command}\n${commandReport(run)}`

/** Names and descriptions for the pages that list tools. These copies are never run. */
export function builtInTools(cwd: string, shell: Shell, ripgrep: string) {
  const scope = workspaceScope(cwd)
  const never = async () => false
  const work = { owner: { targetId: '', botId: '', resumable: false }, hold() {}, keepAlive: <T>(value: Promise<T>) => value }
  return [
    ...workspaceTools(scope, never, () => false), ...searchTools(scope, ripgrep),
    ...shellTools({ shell, ripgrep, commands: new Commands(), scope, permits: () => false, approve: never, work, finished() {} }), ...webTools(never),
    subagentTool({ hold() {}, emit() {}, signal: AbortSignal.abort(), open() { throw Error('Not available') } }),
  ].map(({ name, description }) => ({ name, description }))
}

/** Bind Desktop workspace, permission and approval services for one turn. */
export function localAgents(llm: ModelStream, approve: Approve, limit: () => number, options: LocalAgentOptions = {}) {
  return { async create({ sessionId, meta, agentOptions, signal, setup }: AgentOptions) {
    signal.throwIfAborted()
    const standingPolicy = () => options.defaultPolicy?.() ?? defaultDesktopPolicy
    const session: { policy: DesktopPolicy } = { policy: meta.cetePermission ?? standingPolicy() }
    const abort = new AbortController()
    const active = AbortSignal.any([signal, abort.signal])
    const events = new EventEmitter()
    const rules: ToolMiddleware[] = []
    const prompts: string[] = []
    let grants = meta.ceteWorkspace
    let scope = workspaceScope(meta.cwd, options.profile?.(), grants)
    const { terminal } = options
    const owner = meta.ceteTurn ?? { targetId: sessionId, botId: '', resumable: false }
    const canChange = () => scope.canWrite && grantsWrite(session.policy)
    const webPolicy = () => grants?.webPermission === 'default' ? standingPolicy() : grants?.webPermission ?? session.policy
    const authorize: Approve = async (request, signal) => {
      signal.throwIfAborted()
      const requested = grants
      if (requested?.current && !requested.current()) throw Error('The workspace permissions changed. Start the action again.')
      const action = desktopApproval(request.kind === 'web' ? webPolicy() : session.policy, request)
      if (action !== 'ask') return action === 'allow'
      const allowed = await approve(request, signal)
      return allowed && requested === grants && (requested?.current?.() ?? true)
    }
    const tools = createToolRegistry((name, denied) => {
      if (name === 'git_diff' || name === 'grep') return !denied.has('read')
      if (name === 'write' || name === 'edit' || name === terminal?.shell.name) return canChange()
      if (name === 'command_output') return canChange() && !denied.has(terminal!.shell.name)
      if (name.startsWith('ext_')) {
        return canChange() &&
          !!grants?.roleId && grants.current?.() === true &&
          options.allowExtension?.(grants.roleId, name) === true
      }
      return true
    })
    const bindings: Record<string, unknown> = {
      tools,
      liveAccess: !!meta.refreshAccess,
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
    const emit = (type: string, data: unknown) => { events.emit('session/event', session, { type, data }) }
    const keepAlive = async <T>(work: Promise<T>): Promise<T> => {
      const timer = setInterval(() => emit('turn/waiting', {}), KEEP_ALIVE_MS)
      try { return await work } finally { clearInterval(timer) }
    }
    let instructions = projectInstructions(scope)
    const background = (explore = false) => [
      '[Workspace folders] Follow explicit folder references in this message first, then clear task context. Otherwise default to Primary. If multiple projects fit a specific request, inspect them and ask only if the target is still ambiguous. A reference does not change permissions. Relative paths use the primary folder. For other folders use absolute paths. The most specific folder controls access. Never bypass approval or role restrictions.\n' + scope.description,
      permissionHint(session.policy, explore, webPolicy()),
      instructions,
    ].filter(Boolean)

    /** One model loop with its own tools and record. The reply itself is the first, and its subagents follow the same rules. */
    function openTurn({ registry, signal, systemPrompt, history, emit, frame, undelivered }: {
      registry: Registry
      signal: AbortSignal
      systemPrompt: () => string
      history?: Message[]
      emit: (type: string, data: unknown) => void
      frame: (value: { type: 'start' } | { type: 'chunk'; chunk: Chunk }) => void
      /** Takes the end of a background command when this loop is already over. */
      undelivered: (run: CommandRun) => void
    }) {
      const waiting = new Set<Promise<void>>()
      const hold = (work: Promise<string>) => {
        const entry: Promise<void> = work.then(text => { runner.steer(userMessage(text + replyAgain)) }, () => {})
          .finally(() => { waiting.delete(entry) })
        waiting.add(entry)
      }
      const finished = (run: CommandRun) => {
        if (!runner.steer(userMessage(commandNotice(run)))) undelivered(run)
      }
      const bindFolders = () => {
        const work = { owner, hold, keepAlive }
        return [
          ...workspaceTools(scope, authorize, canChange),
          ...(options.ripgrep ? searchTools(scope, options.ripgrep) : []),
          ...(terminal ? shellTools({ ...terminal, ripgrep: options.ripgrep, scope, permits: registry.permits, approve: authorize, work, finished }) : []),
        ].map(registry.register)
      }
      // A running tool keeps its original scope until it settles, including time spent awaiting approval.
      let unbind = bindFolders()
      const beforeStep = () => {
        if (registry !== tools || !meta.refreshAccess || grants?.current?.() !== false) return
        const next = meta.refreshAccess()
        if (!next?.current?.()) return
        const updated = workspaceScope(next.cwd ?? meta.cwd, options.profile?.(), next, scope.identities)
        for (const remove of unbind) remove()
        scope = updated
        grants = next
        session.policy = next.permission ?? standingPolicy()
        instructions = projectInstructions(scope)
        unbind = bindFolders()
      }
      if (options.web) for (const tool of webTools(authorize)) registry.register(tool)
      for (const tool of options.extensions?.() ?? []) {
        if (!tool.name.startsWith('ext_')) throw Error(`Invalid extension tool name: ${tool.name}`)
        registry.register(tool)
      }
      // Only the parent owns a checklist and a queue. Children cannot wait on their own slots.
      if (registry === tools) {
        registry.register(todoTool())
        registry.register(subagentTool({ hold, emit, signal, open: openSubagent,
          limit: options.maxSubagents, changes: options.subagentChanges }))
      }
      const runner = createTurnRunner({
        model: llm, agentOptions, sessionId, signal, tools: registry, maxToolSteps: limit, contextWindow: owner.contextWindow, compactAt: owner.compactAt,
        systemPrompt, history, middleware: () => [...rules], frame, emit, beforeStep,
        outstanding: () => waiting.size ? Promise.race(waiting) : undefined,
      })
      return runner
    }

    function openSubagent({ kind, history, emit, frame }: {
      kind: SubagentKind; history: Message[]
      emit: (type: string, data: unknown) => void
      frame: (value: { type: 'start' } | { type: 'chunk'; chunk: Chunk }) => void
    }) {
      const stop = new AbortController()
      // Never more than the agent that started it may use, even if its rules change meanwhile.
      const inherited = grants
      const registry = createToolRegistry(name => inherited === grants && tools.permits(name) && (kind === 'general' || exploreTools.has(name)))
      const prompt = [subagentPrompt(kind), ...background(kind === 'explore')].join('\n\n')
      const runner = openTurn({
        registry, history, emit, frame, signal: AbortSignal.any([active, stop.signal]), systemPrompt: () => prompt,
        undelivered: run => { if (!turn.steer(userMessage(commandNotice(run)))) terminal?.onFinished(run) },
      })
      return { ...runner, dispose: () => { stop.abort(); registry.dispose() } }
    }

    let turn: ReturnType<typeof createTurnRunner>
    const acpProvider = agentOptions.provider
    const acpHarness = acpProvider ? options.acp?.harnesses[acpProvider] : undefined
    try {
      if (acpHarness && acpProvider) {
        const modelId = options.acp!.resolveModelId(acpProvider, agentOptions.model, agentOptions.reasoningEffort)
        turn = createAcpTurnRunner({
          harness: acpHarness,
          modelId,
          cwd: scope.folders[0]!,
          scope, permits: tools.permits,
          sessionId,
          policy: session.policy,
          signal: active,
          systemPrompt: () => [...background(), ...prompts].join('\n\n'),
          approve: authorize,
          frame: frame => events.emit('agent/assistant-stream', { frame }),
          emit,
          onContextWindow: size => options.acp?.onContextWindow?.(acpProvider, agentOptions.model, size),
          version: options.acp?.version,
        })
      } else {
        turn = openTurn({
          registry: tools, signal: active, emit, systemPrompt: () => [...background(), ...prompts].join('\n\n'),
          frame: frame => events.emit('agent/assistant-stream', { frame }),
          undelivered: run => terminal?.onFinished(run),
        })
      }
      for (const tool of options.tools ?? []) tools.register(tool)
      await setup(ctx)
      active.throwIfAborted()
    } catch (error) {
      dispose()
      throw error
    }
    return { agent: { id: sessionId, ctx, session, ...turn, cancel: () => abort.abort() }, dispose }
  } }
}
