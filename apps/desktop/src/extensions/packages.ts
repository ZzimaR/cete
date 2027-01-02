import { createHash } from 'node:crypto'
import { lstatSync, readdirSync, readFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { redactSecrets } from '@cete/contracts/secret-patterns.ts'
import type { MarketItem, PluginBundle } from '@cete/contracts/desktop.ts'
import type { MarketSource } from '@cete/contracts/plugins.ts'
import {
  harnessDraft, httpsUrl, identifier, marketSource, pluginCommand, pluginIcon, pluginPlatforms, pluginTheme, providerPreset, safe, serviceDraft,
} from './services.ts'

const limit = 256 * 1024
export const officialMarketSource: MarketSource = {
  id: 'official',
  name: 'Cete Official Market',
  url: 'https://raw.githubusercontent.com/ZzimaR/cete-plugins/main/market/index.json',
  builtin: true,
}

function displayField(value: string, limit: number) {
  if (!safe(value) || value.length > limit) throw Error('Invalid package')
  return value
}

function localizedText(raw: PluginBundle['locales']) {
  if (raw === undefined) return
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error('Invalid locales')
  const locales: NonNullable<PluginBundle['locales']> = {}
  for (const lang of ['en', 'zh'] as const) {
    const entry = raw[lang]
    if (entry === undefined) continue
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw Error('Invalid locale')
    locales[lang] = {
      ...(entry.name !== undefined && { name: displayField(entry.name, 80) }),
      ...(entry.description !== undefined && { description: displayField(entry.description, 200) }),
    }
  }
  return Object.keys(locales).length ? locales : undefined
}

function checkIdentity(raw: PluginBundle | MarketItem) {
  if (!identifier(raw.id) || !safe(raw.version) || !/^\d+\.\d+\.\d+$/.test(raw.version) ||
    raw.author !== undefined && (!safe(raw.author) || raw.author.length > 60)) throw Error('Invalid package')
  const locales = localizedText(raw.locales)
  const platforms = pluginPlatforms(raw.platforms)
  const icon = pluginIcon(raw.icon)
  return {
    id: raw.id,
    name: displayField(raw.name, 80),
    ...(raw.description !== undefined && { description: displayField(raw.description, 200) }),
    version: raw.version,
    ...(locales ? { locales } : {}),
    ...(raw.author ? { author: raw.author.trim() } : {}),
    ...(platforms ? { platforms } : {}),
    ...(icon ? { icon } : {}),
  }
}

function instructions(text: string) {
  if (typeof text !== 'string' || !text.trim() || text.length > 16000 || /[\0\u202a-\u202e\u2066-\u2069]/.test(text) ||
      redactSecrets(text) !== text) throw Error('Invalid instructions')
  return text
}

/** Copy only declarative fields. Never load code, paths, author-supplied roles or credentials. */
export function bundle(raw: PluginBundle): PluginBundle {
  if (raw.schemaVersion !== undefined && raw.schemaVersion !== 1) throw Error('Unsupported schemaVersion')
  const identity = checkIdentity(raw)
  const homepage = raw.homepage !== undefined ? httpsUrl(raw.homepage) : undefined
  const { services = [], harnesses = [], providers = [], skills = [], agents = [], commands = [], themes = [] } = raw
  if (![services, harnesses, providers, skills, agents].every(items => Array.isArray(items) && items.length <= 12) ||
      !Array.isArray(commands) || commands.length > 24 ||
      !Array.isArray(themes) || themes.length > 8 ||
      !services.length && !harnesses.length && !providers.length && !skills.length && !agents.length && !commands.length && !themes.length) {
    throw Error('Invalid contents')
  }
  const name = (value: string) => {
    if (!safe(value) || value.length > 60) throw Error('Invalid name')
    return value
  }
  const cleanHarnesses = harnesses.map(harnessDraft)
  const cleanProviders = providers.map(providerPreset)
  const cleanCommands = commands.map(pluginCommand)
  const cleanThemes = themes.map(pluginTheme)
  if (new Set(cleanHarnesses.map(item => item.id)).size !== cleanHarnesses.length ||
      new Set(cleanProviders.map(item => item.id)).size !== cleanProviders.length ||
      new Set(cleanCommands.map(item => item.name)).size !== cleanCommands.length ||
      new Set(cleanThemes.map(item => item.id)).size !== cleanThemes.length) {
    throw Error('Duplicate entry')
  }
  return {
    ...(raw.schemaVersion !== undefined ? { schemaVersion: 1 as const } : {}),
    ...identity,
    ...(homepage ? { homepage } : {}),
    services: services.map(serviceDraft),
    ...(cleanHarnesses.length ? { harnesses: cleanHarnesses } : {}),
    ...(cleanProviders.length ? { providers: cleanProviders } : {}),
    skills: skills.map(item => ({ name: name(item.name), instructions: instructions(item.instructions) })),
    agents: agents.map(item => ({ name: name(item.name), systemPrompt: instructions(item.systemPrompt) })),
    ...(cleanCommands.length ? { commands: cleanCommands } : {}),
    ...(cleanThemes.length ? { themes: cleanThemes } : {}),
  }
}

export function readFolder(root: string) {
  const path = join(root, 'manifest.json')
  const stat = lstatSync(path)
  if (!lstatSync(root).isDirectory() || !stat.isFile() || stat.nlink !== 1 || stat.size > limit) throw Error('Invalid manifest')
  return bundle(JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, '')))
}

export async function download(url: string, maximum = limit) {
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(15000) })
  if (!response.ok || !response.body) throw Error('Unavailable')
  const reader = response.body.getReader()
  let bytes = 0
  const parts: Uint8Array[] = []
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return Buffer.concat(parts)
      if ((bytes += value.length) > maximum) throw Error('Too large')
      parts.push(value)
    }
  } finally { await reader.cancel().catch(() => {}) }
}

function readLocalFile(path: string) {
  const stat = lstatSync(path)
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > limit) throw Error('Invalid file')
  return readFileSync(path)
}

function normalizeRemoteIndexUrl(url: string) {
  const parsed = new URL(httpsUrl(url))
  if (parsed.pathname.endsWith('.json')) return parsed.href
  parsed.pathname = parsed.pathname.replace(/\/+$/, '') + '/index.json'
  return parsed.href
}

function indexedItems(source: MarketSource, data: Buffer, address: (id: string) => string, local = false): MarketItem[] {
  const rows = JSON.parse(data.toString('utf8').replace(/^\uFEFF/, ''))
  if (!Array.isArray(rows) || rows.length > 100) throw Error('Invalid index')
  const ids = new Set<string>()
  return rows.map(item => {
    const identity = checkIdentity(item)
    if (ids.has(identity.id)) throw Error('Duplicate plugin ID')
    ids.add(identity.id)
    if (typeof item.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(item.sha256)) throw Error('Invalid checksum')
    return {
      ...identity, sha256: item.sha256, url: address(identity.id),
      sourceId: source.id, sourceName: source.name, ...(local && { local: true }),
    }
  })
}

async function loadMarketSource(rawSource: MarketSource): Promise<MarketItem[]> {
  const source = marketSource(rawSource)
  const local = !/^https:\/\//i.test(source.url) && isAbsolute(source.url)
  if (local) {
    if (!lstatSync(source.url).isDirectory()) throw Error('Invalid local market')
    const indexPath = join(source.url, 'index.json')
    const indexStat = lstatSync(indexPath, { throwIfNoEntry: false })
    if (indexStat?.isFile()) {
      return indexedItems(source, readLocalFile(indexPath), id => join(source.url, id, 'manifest.json'), true)
    }
    const items: MarketItem[] = []
    for (const entry of readdirSync(source.url, { withFileTypes: true }).slice(0, 100)) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue
      const manifestPath = join(source.url, entry.name, 'manifest.json')
      const stat = lstatSync(manifestPath, { throwIfNoEntry: false })
      if (!stat?.isFile() || stat.nlink !== 1 || stat.size > limit) continue
      const data = readFileSync(manifestPath)
      const plugin = bundle(JSON.parse(data.toString('utf8').replace(/^\uFEFF/, '')))
      if (items.some(row => row.id === plugin.id)) throw Error('Duplicate plugin ID')
      items.push({
        ...checkIdentity(plugin),
        sha256: createHash('sha256').update(data).digest('hex'),
        url: manifestPath,
        sourceId: source.id,
        sourceName: source.name,
        local: true,
      })
    }
    return items
  }
  const indexUrl = normalizeRemoteIndexUrl(source.url)
  const baseUrl = new URL('./', indexUrl).href
  return indexedItems(source, await download(indexUrl), id => new URL(id + '/manifest.json', baseUrl).href)
}

export async function marketIndex(sources: readonly MarketSource[] = [officialMarketSource]): Promise<MarketItem[]> {
  const list = sources.length ? sources : [officialMarketSource]
  const settled = await Promise.allSettled(list.map(loadMarketSource))
  const items: MarketItem[] = []
  let firstError: unknown
  let succeeded = 0
  for (const res of settled) {
    if (res.status === 'fulfilled') {
      succeeded++
      items.push(...res.value)
    } else if (!firstError) {
      firstError = res.reason
    }
  }
  if (!succeeded && firstError) throw firstError
  return items
}

export function verifyPackage(item: MarketItem, data: Buffer) {
  if (createHash('sha256').update(data).digest('hex') !== item.sha256) throw Error('Checksum mismatch')
  const plugin = bundle(JSON.parse(data.toString('utf8').replace(/^\uFEFF/, '')))
  if (item.id !== plugin.id || item.version !== plugin.version || item.name !== plugin.name) throw Error('Identity mismatch')
  return plugin
}

export async function marketDownload(item: MarketItem) {
  if (item.local) {
    if (!isAbsolute(item.url) || /^[\\/]{2}/.test(item.url)) throw Error('Invalid local path')
    return verifyPackage(item, readLocalFile(item.url))
  }
  return verifyPackage(item, await download(httpsUrl(item.url)))
}
