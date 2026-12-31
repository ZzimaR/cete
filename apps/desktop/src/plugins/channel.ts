import { createHash, verify, randomUUID } from 'node:crypto'
import { existsSync, lstatSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { planFor, validateManifest, type PlanManifest, type ViewManifest } from '@cete/contracts/plans.ts'
import { registerPlan } from '@cete/contracts/providers.ts'
import { download, officialMarketSource } from '../extensions/packages.ts'

const base = new URL('../channel/', officialMarketSource.url)
const maxIndex = 1024 * 1024
const maxPayload = 2 * 1024 * 1024
type Release = { manifest: PlanManifest | ViewManifest; hash: string; bytes: number }
type Index = { data: string; signature: string }
type View = { manifest: ViewManifest; view: string }
export type Installed = { manifest: PlanManifest; code: string; view: string }

export function verifyIndex(raw: Index, publisher: string) {
  const { data, signature } = raw
  if (typeof data !== 'string' || data.length > maxIndex || typeof signature !== 'string' ||
      !verify(null, Buffer.from(data), publisher, Buffer.from(signature, 'base64'))) throw Error('Invalid publisher signature')
  const { version, releases } = JSON.parse(data)
  if (version !== 1 || !Array.isArray(releases)) throw Error('Incompatible channel')
  const ids = new Set<string>(), sources = new Set<string>()
  for (const { manifest, hash, bytes } of releases as Release[]) {
    validateManifest(manifest)
    if (ids.has(manifest.id) || manifest.mode !== 'view' && sources.has(manifest.quotaSource) || !/^[a-f0-9]{64}$/.test(hash) ||
        !Number.isSafeInteger(bytes) || bytes < 1 || bytes > maxPayload) throw Error('Invalid release')
    ids.add(manifest.id)
    if (manifest.mode !== 'view') sources.add(manifest.quotaSource)
  }
  return releases as Release[]
}

function unpack(release: Release, payload: Buffer): Installed | View {
  if (payload.length !== release.bytes || createHash('sha256').update(payload).digest('hex') !== release.hash) {
    throw Error('Plugin checksum mismatch')
  }
  const { code, view } = JSON.parse(gunzipSync(payload, { maxOutputLength: 5 * 1024 * 1024 }).toString('utf8'))
  if (typeof view !== 'string' || view.length > 512 * 1024 || release.manifest.views?.length && !view) throw Error('Invalid view')
  if (release.manifest.mode === 'view') {
    if (code !== undefined) throw Error('Unexpected backend')
    return { manifest: release.manifest, view }
  }
  if (typeof code !== 'string' || !code) throw Error('Invalid package')
  return { manifest: release.manifest, code, view }
}

function atomic(file: string, data: unknown) {
  const temp = file + '.' + randomUUID()
  writeFileSync(temp, JSON.stringify(data), { flag: 'wx', mode: 0o600 })
  try { renameSync(temp, file) } catch (error) { unlinkSync(temp); throw error }
}

function read(file: string) {
  const stat = lstatSync(file)
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > 5 * 1024 * 1024) throw Error('Invalid package file')
  return JSON.parse(readFileSync(file, 'utf8'))
}

/** Each installed file retains its signed index so offline restarts require no network or mutable trust data. */
export class PlanChannel {
  private profile: string
  private publisher: string
  private available = new Map<string, { release: Release; index: Index }>()
  private installed = new Map<string, Installed | View>()
  private catalog: string
  private refreshing?: Promise<void>

  constructor(profile: string, publisher: string) {
    this.profile = profile
    this.publisher = publisher
    this.catalog = join(profile, 'plan-index.json')
    for (const file of readdirSync(profile)) {
      const id = /^plan-([a-z][a-z0-9_]{0,31})\.package$/.exec(file)?.[1]
      if (!id) continue
      try {
        const { index, payload } = read(join(profile, file))
        const release = verifyIndex(index, publisher).find(r => r.manifest.id === id)
        if (!release) throw Error()
        const pkg = unpack(release, Buffer.from(payload, 'base64'))
        this.register(pkg.manifest)
        this.installed.set(id, pkg)
      } catch { console.warn('Ignoring invalid package', id) }
    }
    if (existsSync(this.catalog)) {
      try { this.accept(read(this.catalog)) } catch { console.warn('Ignoring invalid market cache') }
    }
  }

  get(id: string) {
    const item = this.installed.get(id)
    return item && 'code' in item ? item : undefined
  }
  view(id: string) { return this.installed.get(id) }
  views() {
    const result = new Map<string, ViewManifest>()
    for (const { release: { manifest } } of this.available.values()) {
      if (manifest.mode === 'view') result.set(manifest.id, manifest)
    }
    for (const { manifest } of this.installed.values()) {
      if (manifest.mode === 'view') result.set(manifest.id, manifest)
    }
    return [...result.values()].map(manifest => ({ manifest, installed: this.installed.has(manifest.id) }))
  }
  private register(manifest: PlanManifest | ViewManifest) {
    if (manifest.mode === 'view') return
    const current = planFor(manifest.id)
    if (!current) registerPlan(manifest)
    else if (current.mode !== manifest.mode || current.url !== manifest.url ||
      current.quotaSource !== manifest.quotaSource) throw Error('Provider identity changed')
    else Object.assign(current, manifest)
  }
  private accept(index: Index) {
    const releases = verifyIndex(index, this.publisher)
    for (const { manifest } of releases) if (!this.installed.has(manifest.id)) this.register(manifest)
    this.available = new Map(releases.map(release => [release.manifest.id, { release, index }]))
  }
  refresh() {
    return this.refreshing ??= this.fetchCatalog().finally(() => { this.refreshing = undefined })
  }
  private async fetchCatalog() {
    const index = JSON.parse((await download(new URL('index.json', base).href, maxIndex)).toString('utf8'))
    this.accept(index)
    atomic(this.catalog, index)
  }
  async install(id: string, start?: (pkg: Installed) => Promise<void>) {
    if (this.installed.has(id)) throw Error('Already installed')
    const item = this.available.get(id)
    if (!item) throw Error('Unavailable release')
    const native = item.release.manifest.mode !== 'view'
    if (native !== Boolean(start)) throw Error('Wrong package type')
    const { release, index } = item
    const payload = await download(new URL(release.hash + '.gz', base).href, release.bytes)
    const pkg = unpack(release, payload)
    if (this.available.get(id) !== item || this.installed.has(id)) throw Error('Catalog changed')
    if ('code' in pkg) await start!(pkg)
    atomic(join(this.profile, 'plan-' + release.manifest.id + '.package'), { index, payload: payload.toString('base64') })
    this.installed.set(id, pkg)
  }
  uninstall(id: string) {
    const pkg = this.installed.get(id)
    if (!pkg) throw Error('Unavailable package')
    unlinkSync(join(this.profile, 'plan-' + pkg.manifest.id + '.package'))
    this.installed.delete(id)
  }
}
