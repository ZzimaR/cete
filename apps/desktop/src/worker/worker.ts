import { notice } from '@cete/contracts/notice.ts'
import { startBackend, type Backend } from '../plugins/backend.ts'
import { detachPackage, registerPackage } from '../plugins/index.ts'
import { isPlan, planConnected, planList } from '@cete/contracts/plans.ts'
import { describeModel } from '@cete/contracts/model-options.ts'
import { harnessIdOf, pluginProviderId } from '@cete/contracts/plugins.ts'
import { isPluginProviderId, official, resolveProviderInfo } from '@cete/contracts/providers.ts'
import { localHistory } from '../runtime/local-history.ts'
import { importPath, inspectorPath } from '@cete/contracts/desktop.ts'
import { inspect } from '../runtime/inspect.ts'
import { cetePaths } from '@cete/contracts/route.ts'
import { CeteStore, CeteRuntime, createCeteFetchRoutes, readCeteConfig, registerCeteTools } from '@cete/core/host'
import manifest from '../../package.json' with { type: 'json' }
import type { DesktopSettings } from '@cete/contracts/desktop.ts'
import type { Language } from '@cete/contracts/language.ts'
import { builtInTools, commandNotice, desktopTool, localAgents } from '../runtime/agent.ts'
import { ModelClient } from '../runtime/providers.ts'
import { resolveGroupedModelId, type AcpHarnessSpec } from '../runtime/acp.ts'
import { planPackage } from '../plugins/index.ts'
import { harnessProcessEnv, type ActiveHarness } from '../extensions/services.ts'
import type { Command, Reply } from '../transport.ts'
import type { Approve, Tool } from '../runtime/files.ts'
import { snapshotProfile } from '../storage/snapshots.ts'
import { dirname, join } from 'node:path'
import { realpathSync } from 'node:fs'
import { browserClient } from '../extensions/browser.ts'
import { extensionCatalog } from '../extensions/catalog.ts'
import { Commands } from '../runtime/commands.ts'
import { findShell } from '../runtime/shell.ts'

// The build places ripgrep beside the worker.
const ripgrep = join(__dirname, process.platform === 'win32' ? 'rg.exe' : 'rg')
const send = (data: Reply) => process.parentPort.postMessage(data)
const browser = browserClient(send)
const requests = new Map<number, AbortController>()
const approve: Approve = async (request, signal) =>
  await runtime!.approvals.request(request, signal) === 'allowed-once'

const subagentChanges = new EventTarget()
let settings: DesktopSettings
let keys: Record<string, string> = {}
let language: Language
let runtime: CeteRuntime | undefined
let extensions: ReturnType<typeof extensionCatalog> | undefined
let routes: ReturnType<typeof createCeteFetchRoutes>
const config = readCeteConfig()
let sequence = 0
const accessRequests = new Map<number, (token?: string) => void>()
const acpHarnesses: Record<string, AcpHarnessSpec> = {}
function syncPluginHarnesses(active: ActiveHarness[]) {
  for (const key of Object.keys(acpHarnesses)) {
    if (isPluginProviderId(key)) delete acpHarnesses[key]
  }
  for (const item of active) {
    const pid = pluginProviderId(item.id)
    acpHarnesses[pid] = {
      id: pid,
      async resolve() {
        return { command: item.command, args: item.args, env: harnessProcessEnv(item.secret) }
      },
    }
  }
}
const reportContextWindow = (provider: string, model: string, size: number) => {
  send({ kind: 'context-window', provider, model, size })
}

const llm = new ModelClient(() => settings, id =>
  isPlan(id) ? (planConnected(settings.planStates?.[id]) ? 'connected' : '')
    : isPluginProviderId(id) ? (settings.configuredProviders[id] ? 'connected' : '')
    : keys[id] ?? '',
  (model, signal, provider) => new Promise(resolve => {
    const client = settings.planStates?.[provider]?.active
    if (!client || signal?.aborted) return resolve(undefined)
    const id = ++sequence
    const cancel = () => accessRequests.get(id)?.()
    const timer = setTimeout(cancel, 30000)
    signal?.addEventListener('abort', cancel, { once: true })
    accessRequests.set(id, token => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', cancel)
      accessRequests.delete(id)
      resolve(client === settings.planStates?.[provider]?.active ? token : undefined)
    })
    send({ kind: 'access', id, provider, client, model })
  }),
  { harnesses: acpHarnesses, onContextWindow: reportContextWindow })
const sharedTools: Tool[] = []
const shell = findShell()
const commands = new Commands()
function register(tool: Tool) {
  const selected = desktopTool(tool, approve)
  if (!selected) return () => {}
  sharedTools.push(selected)
  return () => {
    const index = sharedTools.indexOf(selected)
    if (index >= 0) sharedTools.splice(index, 1)
  }
}

const services: Record<string, unknown> = {
  llm,
  agentDefaultModel: { currentSelection: () => ({ provider: settings.provider, model: settings.model,
    ...(describeModel(settings, settings.provider, settings.model).levels.length ? { reasoningEffort: settings.reasoningEffort } : {}) }) },
  credentials: { resolve: (name: string) => name === 'DEEPSEEK_API_KEY' && keys[official] ? { value: keys[official] } : undefined },
  commands,
}

function configure(data: Extract<Command, { kind: 'configure' }>) {
  const previousLimit = settings?.maxSubagents
  settings = data.settings
  for (const { id, mode } of planList()) {
    delete acpHarnesses[id]
    if (mode !== 'local' || !planConnected(settings.planStates?.[id])) continue
    try {
      const harness = planPackage(id)?.harness
      if (harness) acpHarnesses[id] = harness
    } catch { console.warn('Unavailable model engine', id) }
  }
  if (previousLimit !== settings.maxSubagents) subagentChanges.dispatchEvent(new Event('change'))
  keys = data.keys
  language = data.language
  Object.assign(config, readCeteConfig(settings.config), { dataDir: settings.dataDir, defaultProvider: settings.provider })
  if (runtime) return
  const store = new CeteStore(settings.dataDir, { language: () => language })
  const profile = realpathSync.native(dirname(settings.dataDir))
  const catalog = extensions = extensionCatalog(profile, approve, browser.read, () => send({ kind: 'extensions-invalid' }))
  services.agents = localAgents(llm, approve, () => settings.maxToolSteps,
    { defaultPolicy: () => settings.defaultPermission, maxSubagents: () => settings.maxSubagents, subagentChanges,
      tools: sharedTools, ripgrep, profile: () => profile, ...catalog, web: true,
      acp: {
        harnesses: acpHarnesses,
        resolveModelId: (provider, model, effort) => {
          if (isPlan(provider)) return resolveGroupedModelId(settings.planStates?.[provider]?.models, model, effort)
          if (isPluginProviderId(provider)) {
            const harness = settings.pluginHarnesses?.find(item => item.id === harnessIdOf(provider))
            return resolveGroupedModelId(harness?.models, model, effort)
          }
          return model
        },
        onContextWindow: reportContextWindow,
        version: manifest.version,
      },
      terminal: { shell, commands,
      onFinished(run) {
        const { owner, command } = run.input
        if (owner.resumable) void runtime?.resumeAfterCommand(owner, commandNotice(run), { command, exitCode: run.exitCode })
          .catch(error => console.warn('[cete] resume after command failed', error instanceof Error ? error.name : 'unknown'))
      } } })
  // Only tool metadata is global. Execution always goes through the current role's registry.
  const definitions = builtInTools(store.dataDir, shell, ripgrep)
  services.tools = { getAll: () => [...definitions, ...catalog.extensions().map(({ name, description }) => ({ name, description }))] }
  const context = {
    version: manifest.version, tools: { register }, get: (name: string) => services[name],
    supportsCeteTools: (provider: string) => !acpHarnesses[provider || settings.provider],
    canUseTool: (role: string, name: string, readOnly: boolean) =>
      !name.startsWith('ext_') || (!readOnly && catalog.allowExtension(role, name)),
  }
  runtime = new CeteRuntime(context, store, config)
  runtime.approvals.onPending(({ botId, botName, path }) => {
    send({ kind: 'attention', botId, name: botName, canManageBots: store.getBot(botId)?.canManageBots, path })
  })
  registerCeteTools(context, runtime)
  routes = createCeteFetchRoutes(runtime)
  runtime.startTaskRecovery()
  runtime.schedules.start()
  const snapshot = () => {
    try {
      if (runtime?.getActiveRunsCount() || runtime?.tasks.listTasks({ status: 'active', preview: true }).some(task => task.status === 'running')) return
      snapshotProfile(profile)
    } catch { send({ kind: 'snapshot-failed' }) }
  }
  setTimeout(snapshot, 15_000).unref()
  setInterval(snapshot, 60 * 60_000).unref()
  send({ kind: 'ready' })
}

async function dispatch(command: Extract<Command, { kind: 'request' }>, signal: AbortSignal) {
  const url = new URL(command.url)
  if (command.method === 'POST' && url.pathname === importPath && runtime && command.body) {
    return localHistory(runtime.getStore(), JSON.parse(new TextDecoder().decode(command.body)), signal)
  }
  if (command.method === 'GET' && url.pathname === inspectorPath && runtime) {
    return inspect(url, runtime.getStore(), commands, realpathSync.native(dirname(settings.dataDir)), signal)
  }
  const route = routes.find(r => r.path === url.pathname && r.methods.includes(command.method as 'GET' | 'POST'))
  if (!route) return Response.json({ error: 'Unknown Cete route' }, { status: 404 })
  let body = command.body
  if (url.pathname === cetePaths.botsSave && body) {
    const input = JSON.parse(new TextDecoder().decode(body))
    if (input.modelConfig?.source === 'custom' || input.modelConfig?.apiKey) {
      const error = 'Set up a model provider in the desktop settings.'
      return Response.json({ error, notice: notice(error) }, { status: 400 })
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
    if (new URL(data.url).pathname === cetePaths.send && response.ok && !controller.signal.aborted) {
      // Approval notifications use a separate channel and must never be muted.
      const { botId, sessionId } = JSON.parse(new TextDecoder().decode(data.body))
      if (runtime?.getStore().getSession(botId, sessionId).muted) return
      send({ kind: 'notify', event: 'turn-finished' })
    }
  } catch {
    send({ kind: 'error', id })
  } finally {
    requests.delete(id)
  }
}

const backends = new Map<string, Backend>()
async function syncPackages(packages: Extract<Command, { kind: 'plan-packages' }>['packages']) {
  for (const [id, backend] of backends) {
    if (packages.some(item => item.manifest.id === id)) continue
    detachPackage(id)
    backends.delete(id)
    backend.stop()
  }
  for (const pkg of packages) {
    const id = pkg.manifest.id
    if (backends.has(id)) continue
    try {
      const backend = await startBackend(join(__dirname, 'plugin.cjs'), pkg)
      registerPackage(backend.pkg, id)
      backends.set(id, backend)
    } catch { console.warn('Unavailable model backend', id) }
  }
}

let ready = Promise.resolve()
process.parentPort.on('message', async ({ data }: { data: Command }) => {
  if (data.kind === 'plan-packages') { ready = ready.then(() => syncPackages(data.packages)); return }
  await ready
  switch (data.kind) {
    case 'extensions': extensions?.update(data.servers); break
    case 'harnesses': syncPluginHarnesses(data.harnesses); break
    case 'page': browser.deliver(data.id, data.text); break
    case 'access': return accessRequests.get(data.id)?.(data.token)
    case 'plan-session': return llm.resetPlan(data.provider, data.client, data.action)
    case 'configure':
      try { configure(data) }
      catch (error) {
        const cause = (error as Error)?.cause ?? error
        const code = (cause as NodeJS.ErrnoException)?.code ?? ''
        const reason = ['EACCES', 'EPERM', 'ENOSPC', 'EROFS'].includes(code) ? 'permission'
          : code.startsWith('ERR_SQLITE') ? 'database'
          : error instanceof Error && error.message.includes('bots.json') ? 'roster' : 'start'
        send({ kind: 'startup-failure', reason })
        setTimeout(() => process.exit(1), 100)
      }
      break
    case 'request': void serve(data); break
    case 'cancel': requests.get(data.id)?.abort(); break
    case 'overview': {
      try {
        if (!runtime) throw Error('Starting')
        const { input, cached, output } = runtime.usage.report('today').totals
        send({ kind: 'overview', summary: {
          provider: resolveProviderInfo(settings.provider, settings.customProviders, settings.pluginHarnesses)?.name ?? settings.provider, input, cached, output, active: runtime.getActiveRunsCount(),
          tasks: runtime.tasks.countActiveTasks(), unread: runtime.tasks.inbox.unreadCount('user'),
        } })
      } catch { send({ kind: 'overview' }) }
      break
    }
    case 'check-exit':
      send({ kind: 'activity', busy: Boolean(commands.active || runtime?.getActiveRunsCount() ||
        runtime?.tasks.listTasks({ status: 'active', preview: true }).some(task => task.status === 'running')) })
      break
    case 'stop':
      for (const request of requests.values()) request.abort()
      runtime?.dispose()
      void Promise.allSettled([extensions?.dispose(), commands.dispose()]).finally(() => process.exit(0))
  }
})
