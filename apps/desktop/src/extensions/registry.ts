import { randomUUID } from 'node:crypto'
import { lstatSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import type { ExtensionAction, ExtensionDashboard, MarketItem, PluginBundle, ServiceDraft, ServiceSummary } from '@cete/contracts/desktop.ts'
import { pluginProviderId, type HarnessDraft, type MarketSource, type PluginHarnessState } from '@cete/contracts/plugins.ts'
import { isPlan } from '@cete/contracts/plans.ts'
import { McpPool } from './mcp.ts'
import { probeAcpHarness } from '../runtime/acp.ts'
import {
  harnessDraft, harnessProcessEnv, hidden, locateHarness, locateProgram, marketSource, sanitizeHarnessModels, serviceDraft, serviceEndpoint, serviceTool, strings, toolId,
  type ActiveHarness, type ActiveServer, type ServiceSecret, type StoredHarness, type StoredServer,
} from './services.ts'
import { redactSecrets } from '@cete/contracts/secret-patterns.ts'
import { bundle, marketDownload, marketIndex, officialMarketSource, readFolder } from './packages.ts'

interface Host {
  choose: (program: boolean) => Promise<string | undefined>
  share: (plugin: PluginBundle) => Promise<void>
  seal: (text: string) => string | undefined
  open: (text: string) => string
  update: (servers: ActiveServer[]) => void
  updateHarnesses?: (harnesses: ActiveHarness[]) => void
}
type Catalog = {
  servers: StoredServer[]
  harnesses: StoredHarness[]
  plugins: PluginBundle[]
  sources: MarketSource[]
  /** Never taken from a manifest. Uninstalling a template releases its origin. */
  origins: Record<string, string>
}

type Probe = { ticket: string; server: StoredServer; secret: ServiceSecret }
type HarnessProbe = { ticket: string; harness: StoredHarness; secret: ServiceSecret }
const limit = 4 * 1024 * 1024
/** A failure the user can act on. */
class ServiceProblem extends Error {}

function checkSources(rows: MarketSource[]) {
  if (rows.length > 12 || new Set(rows.map(item => item.id)).size !== rows.length) throw Error('Invalid sources')
  for (const row of rows) {
    const clean = marketSource(row)
    if (clean.id === officialMarketSource.id || clean.builtin) throw Error('Invalid source id')
  }
}

function makeSourceId(name: string, existing: readonly MarketSource[]) {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^[^a-z]+/, '').slice(0, 20) || 'src'
  const taken = new Set(existing.map(item => item.id))
  if (!taken.has(slug)) return slug
  for (let i = 2; i < 100; i++) {
    const candidate = `${slug.slice(0, 17)}_${i}`
    if (!taken.has(candidate)) return candidate
  }
  return 'src_' + randomUUID().replace(/-/g, '').slice(0, 8)
}

/** The exact place a secret belongs to. Another address, program or argument needs it entered again. */
function place(row: ServiceDraft) {
  return 'url' in row ? { id: row.id, url: row.url } : { id: row.id, command: row.command, args: row.args }
}
function harnessPlace(row: Pick<HarnessDraft, 'id' | 'command' | 'args'>) {
  return { id: row.id, command: row.command, args: row.args }
}
function harnessSummary(row: StoredHarness): PluginHarnessState {
  const { enabled, hasKey, models } = row
  return { ...harnessDraft(row), hasKey, enabled, models: sanitizeHarnessModels(models) }
}
function checkHarnesses(rows: StoredHarness[]) {
  if (rows.length > 16 || new Set(rows.map(item => item.id)).size !== rows.length) throw Error('Invalid harnesses')
  for (const row of rows) {
    harnessDraft(row)
    if (typeof row.enabled !== 'boolean' || !Array.isArray(row.models)) throw Error('Invalid harness state')
  }
}
function summary(server: StoredServer): ServiceSummary {
  const { enabled, selected, roles, hasKey } = server
  return {
    ...serviceDraft(server), enabled, selected, roles, hasKey,
    tools: server.tools.map(({ name, description, uiResourceUri }) => ({
      name,
      description,
      ...(uiResourceUri ? { uiResourceUri } : {}),
      toolName: 'ext_' + toolId(server.id, name),
    })),
  }
}
function check(rows: StoredServer[]) {
  let count = 0, cost = 0
  if (rows.length > 24 || new Set(rows.map(s => s.id)).size !== rows.length) throw Error('Invalid services')
  for (const row of rows) {
    if (!strings(row.roles) || !strings(row.selected) || row.tools.length > 32 ||
        typeof row.enabled !== 'boolean' || row.enabled && (!row.selected.length || !row.roles.length)) throw Error('Invalid grant')
    for (const name of row.selected) {
      const tool = row.tools.find(t => t.name === name)
      if (!tool) throw Error('Unknown tool')
      if (row.enabled) { count++; cost += JSON.stringify(tool).length }
    }
  }
  if (count > 32 || cost > 64000) throw Error('Tool budget exceeded')
}

/** Only the trusted settings window reaches this registry. Tests never grant access. */
export class ExtensionRegistry {
  private records: Catalog = {
    servers: [], harnesses: [], plugins: [], sources: [], origins: {},
  }
  private probe?: Probe
  private harnessProbe?: HarnessProbe
  private preview?: { ticket: string; plugin: PluginBundle; origin: string }
  private market?: MarketItem[]
  private blocked = false
  private host: Host
  private dir: string
  private path: string
  private probing = false

  constructor(profile: string, host: Host) {
    this.host = host
    this.dir = join(profile, 'plugins')
    this.path = join(this.dir, 'catalog.json')
    try {
      mkdirSync(this.dir, { recursive: true, mode: 0o700 })
      if (!lstatSync(this.dir).isDirectory()) throw Error('Invalid directory')
      const stat = lstatSync(this.path, { throwIfNoEntry: false })
      if (!stat) return
      if (!stat.isFile() || stat.nlink !== 1 || stat.size > limit) throw Error('Invalid catalog')
      const data: Catalog = JSON.parse(readFileSync(this.path, 'utf8'))
      check(data.servers)
      const rawHarnesses = Array.isArray(data.harnesses) ? data.harnesses : []
      checkHarnesses(rawHarnesses)
      const rawSources = Array.isArray(data.sources) ? data.sources : []
      checkSources(rawSources)
      this.records = {
        plugins: data.plugins.map(bundle),
        origins: Object.fromEntries(data.plugins.flatMap(({ id }) => {
          const origin = data.origins?.[id]
          return typeof origin === 'string' && origin ? [[id, origin]] : []
        })),
        harnesses: rawHarnesses.map(row => ({ ...harnessSummary(row), credential: row.credential })),
        sources: rawSources.map(marketSource),
        servers: data.servers.map(row => ({
          ...summary(row), credential: row.credential, tools: row.tools.map(tool =>
            serviceTool({ ...tool, inputSchema: tool.parameters })),
        })),
      }
    } catch { this.blocked = true }
  }

  private allSources(): MarketSource[] {
    return [officialMarketSource, ...this.records.sources]
  }

  private harnessSecret(row: StoredHarness): ServiceSecret {
    if (!row.hasKey) return {}
    if (!row.credential || !/^[0-9a-f-]{36}$/.test(row.credential)) throw Error('Invalid credential')
    const path = join(this.dir, row.credential + '.bin')
    const stat = lstatSync(path)
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > 16384) throw Error('Invalid storage')
    const { values, ...bound } = JSON.parse(this.host.open(readFileSync(path, 'utf8'))) as ServiceSecret & Pick<HarnessDraft, 'id' | 'command' | 'args'>
    const names = row.env ?? []
    if (JSON.stringify(bound) !== JSON.stringify(harnessPlace(row)) || !names.length || names.some(name => !values?.[name])) {
      throw Error('Invalid binding')
    }
    return { values }
  }

  harnessStates(): PluginHarnessState[] {
    return this.records.harnesses.map(harnessSummary)
  }

  activeHarnesses(): ActiveHarness[] {
    return this.records.harnesses.flatMap(row => {
      if (!row.enabled) return []
      try { return [{ ...row, secret: this.harnessSecret(row) }] } catch { return [] }
    })
  }

  recordHarnessContextWindow(harnessId: string, modelSlug: string, size: number): boolean {
    if (!Number.isSafeInteger(size) || size < 16_000 || size > 10_000_000) return false
    const idx = this.records.harnesses.findIndex(item => item.id === harnessId)
    if (idx < 0) return false
    const harness = this.records.harnesses[idx]!
    const target = harness.models.find(item => item.slug === modelSlug || Object.values(item.variants ?? {}).includes(modelSlug))
    if (!target || target.contextWindow === size) return false
    const updatedModels = harness.models.map(item => item === target ? { ...item, contextWindow: size } : item)
    const nextHarnesses = this.records.harnesses.map((item, i) => i === idx ? { ...item, models: updatedModels } : item)
    try {
      this.persist({ ...this.records, harnesses: nextHarnesses })
      return true
    } catch { return false }
  }

  private secret(row: StoredServer): ServiceSecret {
    if (!row.hasKey) return {}
    if (!row.credential || !/^[0-9a-f-]{36}$/.test(row.credential)) throw Error('Invalid credential')
    const path = join(this.dir, row.credential + '.bin')
    const stat = lstatSync(path)
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > 16384) throw Error('Invalid storage')
    const { key, values, ...bound } = JSON.parse(this.host.open(readFileSync(path, 'utf8'))) as ServiceSecret & ServiceDraft
    const names = 'command' in row ? row.env ?? [] : []
    if (JSON.stringify(bound) !== JSON.stringify(place(row)) ||
        ('url' in row ? !key : !names.length || names.some(name => !values?.[name]))) throw Error('Invalid binding')
    return { key, values }
  }

  active(): ActiveServer[] {
    return this.records.servers.flatMap(row => {
      if (!row.enabled) return []
      try { return [{ ...row, secret: this.secret(row) }] } catch { return [] }
    })
  }

  private persist(next: Catalog) {
    check(next.servers)
    checkHarnesses(next.harnesses)
    checkSources(next.sources)
    const data = JSON.stringify(next)
    if (Buffer.byteLength(data) > limit || !lstatSync(this.dir).isDirectory()) throw Error('Invalid catalog')
    const temp = this.path + '.' + randomUUID()
    writeFileSync(temp, data, { flag: 'wx', mode: 0o600, flush: true })
    renameSync(temp, this.path)
    const previous = this.records
    this.records = next
    this.probe = this.harnessProbe = this.preview = undefined
    if (previous.servers !== next.servers) this.host.update(this.active())
    if (previous.harnesses !== next.harnesses) this.host.updateHarnesses?.(this.activeHarnesses())
    const keptCredentials = new Set([
      ...next.servers.map(s => s.credential),
      ...next.harnesses.map(h => h.credential),
    ].filter(Boolean))
    for (const row of [...previous.servers, ...previous.harnesses]) {
      if (row.credential && /^[0-9a-f-]{36}$/.test(row.credential) && !keptCredentials.has(row.credential)) {
        try { unlinkSync(join(this.dir, row.credential + '.bin')) } catch { /* No remaining reference. */ }
      }
    }
  }

  /** New values win. A saved one is used again only for the same place. */
  private entered(draft: ServiceDraft, input: { key?: string; values?: Record<string, string> }, saved: ServiceSecret): ServiceSecret {
    if ('url' in draft) {
      const key = input.key ?? saved.key
      if (key && (typeof key !== 'string' || !/^[!-~]{1,1024}$/.test(key))) throw Error('Invalid key')
      return key ? { key } : {}
    }
    if (!draft.env) return {}
    return { values: Object.fromEntries(draft.env.map(name => {
      const value = input.values?.[name] || saved.values?.[name]
      if (typeof value !== 'string' || !value || value.length > 4096 || value.includes('\0')) {
        throw new ServiceProblem('Enter a value for every environment variable.')
      }
      return [name, value]
    })) }
  }

  private async apply(input: ExtensionAction): Promise<Partial<ExtensionDashboard>> {
    const { servers, harnesses, plugins, sources } = this.records
    if (input.action === 'list') return {}
    if (input.action === 'program') return { program: await this.host.choose(true) }
    if (input.action === 'test-harness') {
      this.harnessProbe = undefined
      let draft = harnessDraft(input.draft)
      try { draft = locateHarness(draft) }
      catch { throw new ServiceProblem('Engine executable not found. Install it first or enter the full path.') }
      const existing = harnesses.find(item => item.id === draft.id)
      const saved = existing && JSON.stringify(harnessPlace(existing)) === JSON.stringify(harnessPlace(draft)) ? this.harnessSecret(existing) : {}
      const secret = this.entered({ id: draft.id, command: draft.command, args: draft.args, ...(draft.env ? { env: draft.env } : {}) }, { values: input.values }, saved)
      const signal = AbortSignal.timeout(30_000)
      const models = await probeAcpHarness(draft.command, draft.args, pluginProviderId(draft.id), {
        env: harnessProcessEnv(secret),
        signal,
      })
      if (this.records.harnesses !== harnesses) throw Error('Stale test')
      const harness: StoredHarness = { ...draft, hasKey: Boolean(secret.values && Object.keys(secret.values).length), enabled: true, models }
      const ticket = randomUUID()
      this.harnessProbe = { ticket, harness, secret }
      return { ticket, testedHarness: harnessSummary(harness) }
    }
    if (input.action === 'save-harness') {
      if (!this.harnessProbe || this.harnessProbe.ticket !== input.ticket) throw Error('Stale test')
      const { harness, secret } = this.harnessProbe
      const row: StoredHarness = { ...harness }
      checkHarnesses([...harnesses.filter(item => item.id !== row.id), row])
      if (row.hasKey) {
        const encrypted = this.host.seal(JSON.stringify({ ...harnessPlace(row), ...secret }))
        if (!encrypted) throw Error('No key storage')
        row.credential = randomUUID()
        writeFileSync(join(this.dir, row.credential + '.bin'), encrypted, { mode: 0o600, flag: 'wx', flush: true })
      }
      this.persist({ ...this.records, harnesses: [...harnesses.filter(item => item.id !== row.id), row] })
      return {}
    }
    if (input.action === 'set-harness') {
      const existing = harnesses.find(item => item.id === input.id)
      if (!existing) throw Error('Unknown harness')
      if (input.enabled) this.harnessSecret(existing)
      const updated = { ...existing, enabled: input.enabled }
      this.persist({ ...this.records, harnesses: harnesses.map(item => item.id === input.id ? updated : item) })
      return {}
    }
    if (input.action === 'refresh-harness') {
      const existing = harnesses.find(item => item.id === input.id)
      if (!existing) throw Error('Unknown harness')
      const secret = this.harnessSecret(existing)
      const models = await probeAcpHarness(existing.command, existing.args, pluginProviderId(existing.id), {
        env: harnessProcessEnv(secret),
        signal: AbortSignal.timeout(30_000),
      })
      const prevWindows = new Map(existing.models.map(item => [item.slug, item.contextWindow]))
      const merged = models.map(m => ({ ...m, contextWindow: prevWindows.get(m.slug) ?? m.contextWindow }))
      const updated = { ...existing, models: merged }
      this.persist({ ...this.records, harnesses: harnesses.map(item => item.id === input.id ? updated : item) })
      return {}
    }
    if (input.action === 'delete-harness') {
      this.persist({ ...this.records, harnesses: harnesses.filter(item => item.id !== input.id) })
      return {}
    }
    if (input.action === 'test') {
      this.probe = undefined
      let draft = serviceDraft(input.draft)
      try { draft = locateProgram(draft) }
      catch { throw new ServiceProblem('Program not found. Install it first, or enter the full path to its executable.') }
      const existing = servers.find(server => server.id === draft.id)
      const saved = existing && JSON.stringify(place(existing)) === JSON.stringify(place(draft)) ? this.secret(existing) : {}
      const secret = this.entered(draft, input, saved)
      // A launcher downloads the service the first time, which takes longer than answering.
      const signal = AbortSignal.timeout('url' in draft ? 15_000 : 60_000)
      let output = ''
      const pool = new McpPool(undefined, text => { output = (output + text).slice(-4000) })
      try {
        const tools = await pool.use(draft.id, serviceEndpoint(draft, secret), signal, rows => rows.flatMap(tool => {
          try { return [serviceTool(tool, hidden(secret))] } catch { return [] }
        }).slice(0, 32))
        if (this.records.servers !== servers) throw Error('Stale test')
        if (!tools.length) throw new ServiceProblem('Connected, but this service has no tools Cete can use.')
        const server: StoredServer = { ...draft, hasKey: !!(secret.key || secret.values), roles: [], selected: tools.map(t => t.name), tools, enabled: true }
        const ticket = randomUUID()
        this.probe = { server, ticket, secret }
        return { ticket, tested: summary(server) }
      } catch (error) {
        if (error instanceof ServiceProblem || !output.trim()) throw error
        const text = redactSecrets(hidden(secret).reduce((value, word) => value.replaceAll(word, '[redacted]'), output))
          .replace(/\x1b\[[0-9;]*[A-Za-z]/g, '').replace(/[^\P{Cc}\n\t]|[\u202a-\u202e\u2066-\u2069]/gu, '').trim()
        return { error: 'The program started but did not connect. This is what it wrote.', detail: text.slice(-1200) }
      } finally { pool.clear() }
    }
    if (input.action === 'save' || input.action === 'set' || input.action === 'delete') {
      let row: StoredServer | undefined
      if (input.action === 'save') {
        if (!this.probe || this.probe.ticket !== input.ticket) throw Error('Stale test')
        const { server, secret } = this.probe
        row = { ...server, selected: input.selected, roles: input.roles }
        check([...servers.filter(s => s.id !== server.id), row])
        if (server.hasKey) {
          const encrypted = this.host.seal(JSON.stringify({ ...place(server), ...secret }))
          if (!encrypted) throw Error('No key storage')
          row.credential = randomUUID()
          writeFileSync(join(this.dir, row.credential + '.bin'), encrypted, { mode: 0o600, flag: 'wx', flush: true })
        }
      } else if (input.action === 'set') {
        const existing = servers.find(item => item.id === input.id)
        if (!existing) throw Error('Unknown service')
        if (input.enabled) this.secret(existing)
        row = { ...existing, enabled: input.enabled, selected: input.selected, roles: input.roles }
      }
      const id = input.action === 'delete' ? input.id : row!.id
      const remaining = servers.filter(item => item.id !== id)
      if (row) remaining.push(row)
      this.persist({ ...this.records, servers: remaining })
    } else if (input.action === 'market') {
      this.market = await marketIndex(this.allSources())
    } else if (input.action === 'add-source' || input.action === 'folder-source') {
      let name: string
      let url: string
      if (input.action === 'folder-source') {
        const root = await this.host.choose(false)
        if (!root) return {}
        url = root
        name = basename(root) || root
      } else if (input.action === 'add-source') {
        name = input.name.trim()
        url = input.url.trim()
      } else {
        return {}
      }
      if (!name || !url) throw new ServiceProblem('Enter a source name and a valid HTTPS URL or local folder.')
      if (this.allSources().some(item => item.url === url)) throw new ServiceProblem('This market source is already added.')
      const source = marketSource({ id: makeSourceId(name, this.allSources()), name, url })
      const previewItems = await marketIndex([source]).catch(() => {
        throw new ServiceProblem('Could not read this market source. Check the URL, network, or plugin manifests.')
      })
      if (!previewItems.length) throw new ServiceProblem('No valid plugins were found in this market source.')
      const nextSources = [...sources, source]
      this.persist({ ...this.records, sources: nextSources })
      this.market = await marketIndex(this.allSources())
    } else if (input.action === 'remove-source') {
      if (input.id === officialMarketSource.id) return {}
      const nextSources = sources.filter(item => item.id !== input.id)
      this.persist({ ...this.records, sources: nextSources })
      if (this.market) this.market = this.market.filter(item => item.sourceId !== input.id)
    } else if (input.action === 'folder' || input.action === 'download') {
      this.preview = undefined
      let plugin: PluginBundle
      let origin: string
      if (input.action === 'folder') {
        const root = await this.host.choose(false)
        if (!root) return {}
        origin = join(root, 'manifest.json')
        plugin = readFolder(root)
      } else if (input.action === 'download') {
        const entry = this.market?.find(item => item.id === input.id && (!input.sourceId || item.sourceId === input.sourceId))
        if (!entry) throw Error('Missing item')
        origin = entry.url
        plugin = await marketDownload(entry)
      } else {
        return {}
      }
      if (isPlan(plugin.id)) throw Error('Reserved plan ID')
      const previous = this.records.origins[plugin.id]
      if (typeof previous === 'string' && previous !== origin) {
        throw new ServiceProblem('This plugin came from another source. Uninstall it before switching sources.')
      }
      this.preview = { ticket: randomUUID(), plugin, origin }
      return { preview: plugin, ticket: this.preview.ticket }
    } else if (input.action === 'install') {
      if (!this.preview || this.preview.ticket !== input.ticket) throw Error('Stale preview')
      const { plugin, origin } = this.preview
      this.persist({ ...this.records, origins: { ...this.records.origins, [plugin.id]: origin },
        plugins: [...plugins.filter(p => p.id !== plugin.id), plugin] })
    } else if (input.action === 'uninstall') {
      const origins = { ...this.records.origins }
      delete origins[input.id]
      this.persist({ ...this.records, origins, plugins: plugins.filter(p => p.id !== input.id) })
    } else if (input.action === 'export') {
      const item = plugins.find(p => p.id === input.id)
      if (item) await this.host.share(item)
    } else if (input.action === 'read-app') {
      const server = servers.find(item => item.id === input.serverId && item.enabled)
      if (!server) throw new ServiceProblem('This MCP service is disabled or not found.')
      const allowed = server.tools.some(tool => server.selected.includes(tool.name) && tool.uiResourceUri === input.uri)
      if (!allowed) throw new ServiceProblem('This MCP service does not declare that UI resource.')
      const secret = this.secret(server)
      const pool = new McpPool()
      try {
        const resource = await pool.use(server.id, serviceEndpoint(server, secret), AbortSignal.timeout(15_000),
          (_tools, client) => client.readResource(input.uri))
        return { appContent: { serverId: server.id, ...resource } }
      } finally { pool.clear() }
    } else if (input.action === 'call-app-tool') {
      const server = servers.find(item => item.id === input.serverId && item.enabled)
      if (!server) throw new ServiceProblem('This MCP service is disabled or not found.')
      const declared = server.selected.includes(input.tool) && server.tools.some(tool => tool.name === input.tool)
      if (!declared) throw new ServiceProblem('This tool is not authorized on this MCP service.')
      if (!input.args || typeof input.args !== 'object' || Array.isArray(input.args) || JSON.stringify(input.args).length > 16_384) {
        throw new ServiceProblem('Invalid or oversized tool arguments.')
      }
      const secret = this.secret(server)
      const pool = new McpPool()
      try {
        const rawText = await pool.use(server.id, serviceEndpoint(server, secret), AbortSignal.timeout(30_000), async (tools, client) => {
          const liveTool = tools.find(item => item.name === input.tool)
          if (!liveTool) throw Error('Tool unavailable')
          return client.call(input.tool, input.args)
        })
        const cleaned = redactSecrets(hidden(secret).reduce((value, word) => value.replaceAll(word, '[redacted]'), rawText)).slice(0, 48_000)
        return { appToolResult: { text: cleaned } }
      } finally { pool.clear() }
    }
    return {}
  }

  async manage(input: ExtensionAction): Promise<ExtensionDashboard> {
    const state = () => ({
      servers: this.records.servers.map(summary),
      harnesses: this.records.harnesses.map(harnessSummary),
      plugins: this.records.plugins,
      sources: this.allSources(),
      market: this.market?.filter(item => {
        const origin = this.records.origins[item.id]
        return !isPlan(item.id) && (typeof origin !== 'string' || origin === item.url)
      }),
    })
    const probing = input.action === 'test' || input.action === 'test-harness' || input.action === 'refresh-harness'
    if (this.blocked || (probing && this.probing)) return { ...state(), error: 'Extensions unavailable. Check settings or retry later.' }
    if (probing) this.probing = true
    try {
      const result = await this.apply(input)
      return { ...state(), ...result }
    } catch (error) {
      return { ...state(), error: error instanceof ServiceProblem ? error.message : (input.action === 'test' || input.action === 'test-harness' || input.action === 'refresh-harness') ? 'Connection failed. Check the engine executable, arguments and sign-in state.'
        : input.action === 'market' || input.action === 'download' ? 'Could not download or verify the plugin. Check your network and retry.'
          : 'Could not read or save extensions. Check settings, system key storage and tool limits.' }
    } finally { if (probing) this.probing = false }
  }
}
