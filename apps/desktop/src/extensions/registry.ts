import { randomUUID } from 'node:crypto'
import { lstatSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ExtensionAction, ExtensionDashboard, MarketItem, PluginBundle, ServiceSummary } from '@cete/contracts/desktop.ts'
import { McpPool } from './mcp.ts'
import { serviceDraft, serviceTool, strings, type StoredServer, type ActiveServer } from './services.ts'
import { bundle, marketDownload, marketIndex, readFolder } from './packages.ts'

interface Host {
  choose: (program: boolean) => Promise<string | undefined>
  share: (plugin: PluginBundle) => Promise<void>
  seal: (text: string) => string | undefined
  open: (text: string) => string
  update: (servers: ActiveServer[]) => void
}
type RecordSet = { servers: StoredServer[]; plugins: PluginBundle[] }
type Probe = { ticket: string; server: StoredServer; key: string }
const limit = 4 * 1024 * 1024
function summary(server: StoredServer): ServiceSummary {
  const { enabled, selected, roles, hasKey } = server
  return { ...serviceDraft(server), enabled, selected, roles, hasKey,
    tools: server.tools.map(({ name, description }) => ({ name, description })) }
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
  private records: RecordSet = { servers: [], plugins: [] }
  private probe?: Probe
  private preview?: { ticket: string; plugin: PluginBundle }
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
      const data: RecordSet = JSON.parse(readFileSync(this.path, 'utf8'))
      check(data.servers)
      this.records = { plugins: data.plugins.map(bundle), servers: data.servers.map(row => ({
        ...summary(row), credential: row.credential, tools: row.tools.map(tool =>
          serviceTool({ ...tool, inputSchema: tool.parameters })),
      })) }
    } catch { this.blocked = true }
  }

  private key(row: StoredServer) {
    if (!row.hasKey) return ''
    if (!row.credential || !/^[0-9a-f-]{36}$/.test(row.credential)) throw Error('Invalid credential')
    const path = join(this.dir, row.credential + '.bin')
    const stat = lstatSync(path)
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > 16384) throw Error('Invalid storage')
    const record = JSON.parse(this.host.open(readFileSync(path, 'utf8')))
    if (!('url' in row) || record.id !== row.id || record.url !== row.url || !record.key) throw Error('Invalid binding')
    return record.key as string
  }

  active(): ActiveServer[] {
    return this.records.servers.flatMap(row => {
      if (!row.enabled) return []
      try { return [{ ...row, key: this.key(row) }] } catch { return [] }
    })
  }

  private persist(next: RecordSet) {
    check(next.servers)
    const data = JSON.stringify(next)
    if (Buffer.byteLength(data) > limit || !lstatSync(this.dir).isDirectory()) throw Error('Invalid catalog')
    const temp = this.path + '.' + randomUUID()
    writeFileSync(temp, data, { flag: 'wx', mode: 0o600, flush: true })
    renameSync(temp, this.path)
    const previous = this.records
    this.records = next
    this.probe = this.preview = undefined
    if (previous.servers !== next.servers) this.host.update(this.active())
    for (const row of previous.servers) {
      if (row.credential && /^[0-9a-f-]{36}$/.test(row.credential) && !next.servers.some(s => s.credential === row.credential)) {
        try { unlinkSync(join(this.dir, row.credential + '.bin')) } catch { /* No remaining reference. */ }
      }
    }
  }

  private async apply(input: ExtensionAction): Promise<Partial<ExtensionDashboard>> {
    const { servers, plugins } = this.records
    if (input.action === 'list') return {}
    if (input.action === 'program') return { program: await this.host.choose(true) }
    if (input.action === 'test') {
      this.probe = undefined
      const draft = serviceDraft(input.draft)
      const existing = servers.find(server => server.id === draft.id)
      let key = input.key
      if (key === undefined && existing && 'url' in existing && 'url' in draft && draft.url === existing.url) key = this.key(existing)
      if (key && (!('url' in draft) || typeof key !== 'string' || !/^[!-~]{1,1024}$/.test(key))) throw Error('Invalid key')
      const pool = new McpPool()
      try {
        const endpoint = 'url' in draft ? { url: draft.url, key } : draft
        const tools = await pool.use(draft.id, endpoint, AbortSignal.timeout(15000), rows => rows.flatMap(tool => {
          try { return [serviceTool(tool, key)] } catch { return [] }
        }).slice(0, 32))
        if (this.records.servers !== servers) throw Error('Stale test')
        if (!tools.length) throw Error('No compatible tools')
        const server: StoredServer = { ...draft, hasKey: !!key, roles: [], selected: tools.map(t => t.name), tools, enabled: true }
        const ticket = randomUUID()
        this.probe = { server, ticket, key: key ?? '' }
        return { ticket, tested: summary(server) }
      } finally { pool.clear() }
    }
    if (input.action === 'save' || input.action === 'set' || input.action === 'delete') {
      let row: StoredServer | undefined
      if (input.action === 'save') {
        if (!this.probe || this.probe.ticket !== input.ticket) throw Error('Stale test')
        const { server, key } = this.probe
        row = { ...server, selected: input.selected, roles: input.roles }
        check([...servers.filter(s => s.id !== server.id), row])
        if ('url' in server && key) {
          const encrypted = this.host.seal(JSON.stringify({ id: server.id, url: server.url, key }))
          if (!encrypted) throw Error('No key storage')
          row.credential = randomUUID()
          writeFileSync(join(this.dir, row.credential + '.bin'), encrypted, { mode: 0o600, flag: 'wx', flush: true })
        }
      } else if (input.action === 'set') {
        const existing = servers.find(item => item.id === input.id)
        if (!existing) throw Error('Unknown service')
        if (input.enabled) this.key(existing)
        row = { ...existing, enabled: input.enabled, selected: input.selected, roles: input.roles }
      }
      const id = input.action === 'delete' ? input.id : row!.id
      const remaining = servers.filter(item => item.id !== id)
      if (row) remaining.push(row)
      this.persist({ plugins, servers: remaining })
    } else if (input.action === 'market') {
      this.market = await marketIndex()
    } else if (input.action === 'folder' || input.action === 'download') {
      this.preview = undefined
      let plugin: PluginBundle
      if (input.action === 'folder') {
        const root = await this.host.choose(false)
        if (!root) return {}
        plugin = readFolder(root)
      } else {
        const entry = this.market?.find(item => 'id' in input && item.id === input.id)
        if (!entry) throw Error('Missing item')
        plugin = await marketDownload(entry)
      }
      this.preview = { ticket: randomUUID(), plugin }
      return { preview: plugin, ticket: this.preview.ticket }
    } else if (input.action === 'install') {
      if (!this.preview || this.preview.ticket !== input.ticket) throw Error('Stale preview')
      const { plugin } = this.preview
      this.persist({ servers, plugins: [...plugins.filter(p => p.id !== plugin.id), plugin] })
    } else if (input.action === 'uninstall') {
      this.persist({ servers, plugins: plugins.filter(p => p.id !== input.id) })
    } else if (input.action === 'export') {
      const item = plugins.find(p => p.id === input.id)
      if (item) await this.host.share(item)
    }
    return {}
  }

  async manage(input: ExtensionAction): Promise<ExtensionDashboard> {
    const state = () => ({ servers: this.records.servers.map(summary), plugins: this.records.plugins, market: this.market })
    const probing = input.action === 'test'
    if (this.blocked || (probing && this.probing)) return { ...state(), error: '扩展设置暂不可用，请检查配置或稍后再试。' }
    if (probing) this.probing = true
    try {
      const result = await this.apply(input)
      return { ...state(), ...result }
    } catch {
      return { ...state(), error: input.action === 'test' ? '连接失败，请检查地址、凭据和服务提供的工具。'
        : input.action === 'market' || input.action === 'download' ? '无法下载或校验插件，请检查网络后重试。'
          : '无法保存或读取扩展，请检查配置、系统密钥存储和工具数量。' }
    } finally { if (probing) this.probing = false }
  }
}
