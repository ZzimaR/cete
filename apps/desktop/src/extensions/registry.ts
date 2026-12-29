import { randomUUID } from 'node:crypto'
import { lstatSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ExtensionAction, ExtensionDashboard, MarketItem, PluginBundle, ServiceDraft, ServiceSummary } from '@cete/contracts/desktop.ts'
import { McpPool } from './mcp.ts'
import { hidden, locateProgram, serviceDraft, serviceEndpoint, serviceTool, strings, type ActiveServer, type ServiceSecret, type StoredServer } from './services.ts'
import { redactSecrets } from '@cete/contracts/secret-patterns.ts'
import { bundle, marketDownload, marketIndex, readFolder } from './packages.ts'

interface Host {
  choose: (program: boolean) => Promise<string | undefined>
  share: (plugin: PluginBundle) => Promise<void>
  seal: (text: string) => string | undefined
  open: (text: string) => string
  update: (servers: ActiveServer[]) => void
}
type RecordSet = { servers: StoredServer[]; plugins: PluginBundle[] }
type Probe = { ticket: string; server: StoredServer; secret: ServiceSecret }
const limit = 4 * 1024 * 1024
/** A failure the user can act on. */
class ServiceProblem extends Error {}

/** The exact place a secret belongs to. Another address, program or argument needs it entered again. */
function place(row: ServiceDraft) {
  return 'url' in row ? { id: row.id, url: row.url } : { id: row.id, command: row.command, args: row.args }
}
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
        throw new ServiceProblem('请填写每个环境变量的值。')
      }
      return [name, value]
    })) }
  }

  private async apply(input: ExtensionAction): Promise<Partial<ExtensionDashboard>> {
    const { servers, plugins } = this.records
    if (input.action === 'list') return {}
    if (input.action === 'program') return { program: await this.host.choose(true) }
    if (input.action === 'test') {
      this.probe = undefined
      let draft = serviceDraft(input.draft)
      try { draft = locateProgram(draft) }
      catch { throw new ServiceProblem('没有找到这个程序，请先安装它，或填写可执行文件的完整路径。') }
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
        if (!tools.length) throw new ServiceProblem('已连接，但这个服务没有提供 Cete 能使用的工具。')
        const server: StoredServer = { ...draft, hasKey: !!(secret.key || secret.values), roles: [], selected: tools.map(t => t.name), tools, enabled: true }
        const ticket = randomUUID()
        this.probe = { server, ticket, secret }
        return { ticket, tested: summary(server) }
      } catch (error) {
        if (error instanceof ServiceProblem || !output.trim()) throw error
        const text = redactSecrets(hidden(secret).reduce((value, word) => value.replaceAll(word, '[redacted]'), output))
          .replace(/\x1b\[[0-9;]*[A-Za-z]/g, '').replace(/[^\P{Cc}\n\t]|[\u202a-\u202e\u2066-\u2069]/gu, '').trim()
        return { error: '程序启动后没有正常连接，下面是它输出的内容。', detail: text.slice(-1200) }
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
    } catch (error) {
      return { ...state(), error: error instanceof ServiceProblem ? error.message : input.action === 'test' ? '连接失败，请检查地址、凭据和服务提供的工具。'
        : input.action === 'market' || input.action === 'download' ? '无法下载或校验插件，请检查网络后重试。'
          : '无法保存或读取扩展，请检查配置、系统密钥存储和工具数量。' }
    } finally { if (probing) this.probing = false }
  }
}
