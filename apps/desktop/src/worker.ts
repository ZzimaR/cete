import { supportedEfforts } from '../../../src/shared/reasoning.ts'
import { official, resolveProviderInfo } from '../../../src/shared/providers.ts'
import { CeteStore } from '../../../src/host/store.ts'
import { CeteRuntime } from '../../../src/host/engine.ts'
import { createCeteFetchRoutes } from '../../../src/host/routes.ts'
import { readCeteConfig } from '../../../src/host/config.ts'
import type { DesktopSettings } from '../../../src/shared/desktop.ts'
import { localAgents, permissions } from './agent.ts'
import { DeepSeek } from './deepseek.ts'
import type { Command, Reply } from './transport.ts'
import { workspaceTools, type Approve, type Tool } from './files.ts'
import { registerCeteTools } from '../../../src/host/tools.ts'
import { redactSecrets } from '../../../src/host/memory/extraction.ts'
import { dirname } from 'node:path'
import { realpathSync } from 'node:fs'

const send = (data: Reply) => process.parentPort.postMessage(data)
const requests = new Map<number, AbortController>()
const approve: Approve = async (request, signal) =>
  await runtime!.approvals.request(request, signal) === 'allowed-once'

let settings: DesktopSettings
let keys: Record<string, string> = {}
let runtime: CeteRuntime | undefined
let routes: ReturnType<typeof createCeteFetchRoutes>
const config = readCeteConfig()
const llm = new DeepSeek(() => settings, id => keys[id] ?? '')
const sharedTools: Tool[] = []
function register(tool: Tool) {
  if (tool.name === 'cete_bot_list' || tool.name === 'cete_history') sharedTools.push(tool)
  if (tool.name === 'cete_bot_manage') {
    sharedTools.push({ ...tool, description: 'Create or update a Cete bot or team. Use default model and managed workspace.',
      async execute(args, exec) {
        if (!['create', 'update'].includes(String(args.action)) || args.cwd !== undefined || args.extraCwds !== undefined ||
            args.workspaceWriteCwds !== undefined || args.model || args.provider) throw Error('请在角色编辑器中执行此操作。')
        const detail = redactSecrets(JSON.stringify(args, null, 2))
        if (detail.length > 2400) throw Error('请在角色编辑器中确认较长的配置。')
        if (!await approve({
          hostSessionId: exec.agent.id, callId: exec.callId, tool: 'cete_bot_manage', kind: 'roster', detail,
        }, exec.signal)) throw Error('用户未批准本次操作。')
        exec.signal.throwIfAborted()
        return tool.execute(args, exec)
      },
    })
  }
  return () => {}
}

const services: Record<string, unknown> = {
  ceteDesktop: true,
  llm,
  agentDefaultModel: { currentSelection: () => ({ provider: settings.provider, model: settings.model,
    ...(supportedEfforts(settings.provider, settings.model).length ? { reasoningEffort: settings.reasoningEffort } : {}) }) },
  credentials: { resolve: (name: string) => name === 'DEEPSEEK_API_KEY' && keys[official] ? { value: keys[official] } : undefined },
  agents: localAgents(llm, approve, () => settings.maxToolSteps,
    { tools: sharedTools, profile: () => realpathSync.native(dirname(settings.dataDir)) }),
  approval: { approve }, permissionPresets: permissions,
  attachments: {
    saveImage: ({ data, mediaType }: { data: Uint8Array; mediaType: string }) => ({
      url: 'data:' + mediaType + ';base64,' + Buffer.from(data).toString('base64'),
    }),
  },
}

function configure(data: Extract<Command, { kind: 'configure' }>) {
  settings = data.settings
  keys = data.keys
  Object.assign(config, readCeteConfig(settings.config), { dataDir: settings.dataDir, defaultProvider: settings.provider })
  if (runtime) return
  const store = new CeteStore(settings.dataDir, { desktop: true })
  // Only tool metadata is global. Execution always goes through the current role's registry.
  const definitions = workspaceTools(store.dataDir, approve, () => false).map(({ name, description }) => ({ name, description }))
  services.tools = { getAll: () => definitions }
  const context = { tools: { register }, get: (name: string) => services[name], effect: () => {} }
  runtime = new CeteRuntime(context as never, store, config)
  runtime.approvals.onPending(({ botName, path }) => send({ kind: 'attention', name: botName, ...(path ? { path } : {}) }))
  registerCeteTools(context as never, runtime)
  routes = createCeteFetchRoutes(runtime)
  runtime.startTaskRecovery()
  runtime.schedules.start()
  send({ kind: 'ready' })
}

async function dispatch(command: Extract<Command, { kind: 'request' }>, signal: AbortSignal) {
  const url = new URL(command.url)
  const route = routes.find(r => r.path === url.pathname && r.methods.includes(command.method as 'GET' | 'POST'))
  if (!route) return Response.json({ error: 'Unknown Cete route' }, { status: 404 })
  let body = command.body
  if (url.pathname === '/api/cete/bots-save' && body) {
    const input = JSON.parse(new TextDecoder().decode(body))
    if (input.modelConfig?.source === 'custom' || input.modelConfig?.apiKey) {
      return Response.json({ error: '请在桌面设置中配置模型服务商。' }, { status: 400 })
    }
    if (!input.id && !input.cwd && settings.defaultWorkspace) input.cwd = settings.defaultWorkspace
    body = new TextEncoder().encode(JSON.stringify(input))
  }
  const request = new Request(command.url, {
    method: command.method, signal, headers: { 'content-type': command.contentType },
    ...(body ? { body: new Uint8Array(body) } : {}),
  })
  return await route.fetch(request)
}

async function serve(data: Extract<Command, { kind: 'request' }>) {
  const { id } = data
  const controller = new AbortController()
  requests.set(id, controller)
  try {
    const response = await dispatch(data, controller.signal)
    send({ kind: 'response', id, status: response.status, headers: Object.fromEntries(response.headers) })
    const reader = response.body?.getReader()
    if (reader) {
      controller.signal.addEventListener('abort', () => { void reader.cancel().catch(() => {}) }, { once: true })
      while (!controller.signal.aborted) {
        const { done, value } = await reader.read()
        if (done) break
        send({ kind: 'chunk', id, value })
      }
    }
    send({ kind: 'end', id })
    if (new URL(data.url).pathname === '/api/cete/send' && response.ok && !controller.signal.aborted) {
      send({ kind: 'notify', event: 'turn-finished' })
    }
  } catch {
    send({ kind: 'error', id })
  } finally {
    requests.delete(id)
  }
}

process.parentPort.on('message', ({ data }: { data: Command }) => {
  switch (data.kind) {
    case 'configure': configure(data); break
    case 'request': void serve(data); break
    case 'cancel': requests.get(data.id)?.abort(); break
    case 'overview': {
      try {
        if (!runtime) throw Error('Starting')
        const { input, cached, output } = runtime.usage.report('today').totals
        send({ kind: 'overview', summary: {
          provider: resolveProviderInfo(settings.provider, settings.customProviders)?.name ?? settings.provider, input, cached, output, active: runtime.getActiveRunsCount(),
          tasks: runtime.tasks.countActiveTasks(), unread: runtime.tasks.getUnreadCount('user'),
        } })
      } catch { send({ kind: 'overview' }) }
      break
    }
    case 'check-exit':
      send({ kind: 'activity', busy: Boolean(runtime?.getActiveRunsCount() ||
        runtime?.tasks.listTasks({ status: 'active', preview: true }).some(task => task.status === 'running')) })
      break
    case 'stop':
      for (const request of requests.values()) request.abort()
      runtime?.dispose()
      process.exit(0)
  }
})
