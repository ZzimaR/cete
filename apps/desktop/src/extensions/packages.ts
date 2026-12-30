import { createHash } from 'node:crypto'
import { lstatSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { redactSecrets } from '@cete/contracts/secret-patterns.ts'
import type { MarketItem, PluginBundle } from '@cete/contracts/desktop.ts'
import { harnessDraft, identifier, safe, serviceDraft } from './services.ts'

const limit = 256 * 1024
const market = 'https://raw.githubusercontent.com/ZzimaR/cete/main/market/'
function checkIdentity(raw: PluginBundle | MarketItem) {
  if (!identifier(raw.id) || !safe(raw.name) || raw.name.length > 80 ||
    !safe(raw.version) || !/^\d+\.\d+\.\d+$/.test(raw.version) ||
    raw.description !== undefined && (!safe(raw.description) || raw.description.length > 200)) throw Error('Invalid package')
  return { id: raw.id, name: raw.name, version: raw.version, ...(raw.description ? { description: raw.description } : {}) }
}

function instructions(text: string) {
  if (typeof text !== 'string' || !text.trim() || text.length > 16000 || /[\0\u202a-\u202e\u2066-\u2069]/.test(text) ||
      redactSecrets(text) !== text) throw Error('Invalid instructions')
  return text
}

/** Copy only declarative fields. Never load code, paths, author-supplied roles or credentials. */
export function bundle(raw: PluginBundle): PluginBundle {
  const identity = checkIdentity(raw)
  const { services = [], harnesses = [], skills = [], agents = [] } = raw
  if (![services, harnesses, skills, agents].every(items => Array.isArray(items) && items.length <= 12) ||
      !services.length && !harnesses.length && !skills.length && !agents.length) throw Error('Invalid contents')
  const name = (value: string) => {
    if (!safe(value) || value.length > 60) throw Error('Invalid name')
    return value
  }
  return {
    ...identity,
    services: services.map(serviceDraft),
    ...(harnesses.length ? { harnesses: harnesses.map(harnessDraft) } : {}),
    skills: skills.map(item => ({ name: name(item.name), instructions: instructions(item.instructions) })),
    agents: agents.map(item => ({ name: name(item.name), systemPrompt: instructions(item.systemPrompt) })),
  }
}

export function readFolder(root: string) {
  const path = join(root, 'manifest.json')
  const stat = lstatSync(path)
  if (!lstatSync(root).isDirectory() || !stat.isFile() || stat.nlink !== 1 || stat.size > limit) throw Error('Invalid manifest')
  return bundle(JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, '')))
}

async function download(url: string) {
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(15000) })
  if (!response.ok || !response.body) throw Error('Unavailable')
  const reader = response.body.getReader()
  let bytes = 0
  const parts: Uint8Array[] = []
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return Buffer.concat(parts)
      if ((bytes += value.length) > limit) throw Error('Too large')
      parts.push(value)
    }
  } finally { await reader.cancel().catch(() => {}) }
}

export async function marketIndex(): Promise<MarketItem[]> {
  const rows = JSON.parse((await download(market + 'index.json')).toString())
  if (!Array.isArray(rows) || rows.length > 100) throw Error('Invalid index')
  return rows.map(item => {
    const identity = checkIdentity(item)
    if (!/^[a-f0-9]{64}$/.test(item.sha256)) throw Error('Invalid checksum')
    return { ...identity, sha256: item.sha256, url: market + identity.id + '/manifest.json' }
  })
}

export function verifyPackage(item: MarketItem, data: Buffer) {
  if (createHash('sha256').update(data).digest('hex') !== item.sha256) throw Error('Checksum mismatch')
  const plugin = bundle(JSON.parse(data.toString()))
  if (item.id !== plugin.id || item.version !== plugin.version || item.name !== plugin.name) throw Error('Identity mismatch')
  return plugin
}

export async function marketDownload(item: MarketItem) {
  return verifyPackage(item, await download(item.url))
}
