import { createHash } from 'node:crypto'
import { accessSync, constants, existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'
import type { ServiceDraft, ServiceSummary } from '@cete/contracts/desktop.ts'
import type {
  HarnessDraft, HarnessModel, MarketSource, PluginCommand, PluginHarnessState, PluginIcon, PluginPlatform, PluginTheme, ProviderPreset,
} from '@cete/contracts/plugins.ts'
import { redactSecrets } from '@cete/contracts/secret-patterns.ts'
import { endpointUrl, type Endpoint, type RemoteTool } from './mcp.ts'
import { toolParameters } from './parameters.ts'

export const safe = (s: unknown): s is string => typeof s === 'string' && !!s.trim() && s.length <= 1024 &&
  !/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(s) && redactSecrets(s) === s
export const strings = (v: unknown): v is string[] => Array.isArray(v) && v.length <= 64 && v.every(safe)
export const executable = (v: unknown): v is string => safe(v) && isAbsolute(v) && !/^[\\/]{2}/.test(v) &&
  (process.platform !== 'win32' || /^[a-z]:[\\/].*\.exe$/i.test(v))
export const identifier = (s: string) => safe(s) && /^[a-z][a-z0-9_]{0,19}$/.test(s)
export const hexColor = (v: unknown): v is string => typeof v === 'string' && /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(v)
export function httpsUrl(raw: unknown): string {
  if (!safe(raw) || raw.length > 512) throw Error('Invalid URL')
  const url = new URL(raw.trim())
  if (url.protocol !== 'https:' || url.username || url.password) throw Error('Invalid URL')
  return url.href
}

const PLUGIN_ICON_SYMBOLS = new Set([
  'sparkle', 'terminal', 'globe', 'code', 'wrench', 'bolt', 'book', 'brain', 'chart', 'chat',
  'cpu', 'file', 'folder', 'gitBranch', 'grid', 'key', 'layers', 'moon', 'plan', 'search',
  'shield', 'sliders', 'star', 'sun', 'users',
])
const PLUGIN_PLATFORMS = new Set<PluginPlatform>(['win32', 'darwin', 'linux'])

export function pluginIcon(raw: unknown): PluginIcon | undefined {
  if (raw === undefined) return undefined
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error('Invalid icon')
  const { symbol, color } = raw as PluginIcon
  if (symbol !== undefined && (typeof symbol !== 'string' || !PLUGIN_ICON_SYMBOLS.has(symbol))) throw Error('Invalid icon symbol')
  if (color !== undefined && !hexColor(color)) throw Error('Invalid icon color')
  if (!symbol && !color) return undefined
  return { ...(symbol ? { symbol } : {}), ...(color ? { color } : {}) }
}

export function pluginPlatforms(raw: unknown): PluginPlatform[] | undefined {
  if (raw === undefined) return undefined
  if (!Array.isArray(raw) || !raw.length || raw.length > 3) throw Error('Invalid platforms')
  const out: PluginPlatform[] = []
  for (const item of raw) {
    if (typeof item !== 'string' || !PLUGIN_PLATFORMS.has(item as PluginPlatform) || out.includes(item as PluginPlatform)) {
      throw Error('Invalid platforms')
    }
    out.push(item as PluginPlatform)
  }
  return out
}

export const uiResourceUri = (v: unknown): string | undefined =>
  typeof v === 'string' && /^ui:\/\/[a-zA-Z0-9._:/-]{1,256}$/.test(v) ? v : undefined

export type ServiceTool = { name: string; description: string; parameters: Record<string, unknown>; uiResourceUri?: string }
export type StoredServer = Omit<ServiceSummary, 'tools'> & ServiceDraft & { tools: ServiceTool[]; credential?: string }
export type StoredHarness = PluginHarnessState & { credential?: string }
/** A token for a remote service, or the environment variables of a local program. */
export interface ServiceSecret { key?: string; values?: Record<string, string> }
export type ActiveServer = StoredServer & { secret: ServiceSecret }
export type ActiveHarness = StoredHarness & { secret: ServiceSecret }

const program = (v: unknown): v is string => typeof v === 'string' && /^[a-zA-Z0-9][\w.-]{0,63}$/.test(v)
const variables = (v: unknown): v is string[] => Array.isArray(v) && v.length <= 24 && new Set(v).size === v.length &&
  v.every(name => typeof name === 'string' && /^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(name))

export function serviceDraft(raw: ServiceDraft): ServiceDraft {
  if (!identifier(raw.id)) throw Error('Invalid service id')
  if ('url' in raw && safe(raw.url)) return { id: raw.id, url: endpointUrl(raw.url) }
  if ('command' in raw && (executable(raw.command) || program(raw.command)) && strings(raw.args) && variables(raw.env ?? [])) {
    return { id: raw.id, command: raw.command, args: raw.args, ...(raw.env?.length && { env: raw.env }) }
  }
  throw Error('Invalid server')
}

export function harnessDraft(raw: HarnessDraft): HarnessDraft {
  if (!identifier(raw.id)) throw Error('Invalid harness id')
  if (!safe(raw.name) || raw.name.length > 60) throw Error('Invalid harness name')
  if (raw.description !== undefined && (!safe(raw.description) || raw.description.length > 200)) throw Error('Invalid harness description')
  const installUrl = raw.installUrl !== undefined ? httpsUrl(raw.installUrl) : undefined
  if (raw.loginHint !== undefined && (!safe(raw.loginHint) || raw.loginHint.length > 200)) throw Error('Invalid harness loginHint')
  if ((executable(raw.command) || program(raw.command)) && strings(raw.args) && variables(raw.env ?? [])) {
    return {
      id: raw.id,
      name: raw.name.trim(),
      command: raw.command,
      args: raw.args,
      ...(raw.env?.length ? { env: raw.env } : {}),
      ...(raw.description ? { description: raw.description } : {}),
      ...(installUrl ? { installUrl } : {}),
      ...(raw.loginHint ? { loginHint: raw.loginHint.trim() } : {}),
    }
  }
  throw Error('Invalid harness')
}

export function providerPreset(raw: ProviderPreset): ProviderPreset {
  if (!raw || typeof raw !== 'object' || !identifier(raw.id)) throw Error('Invalid provider preset id')
  if (!safe(raw.name) || raw.name.length > 60) throw Error('Invalid provider preset name')
  if (!safe(raw.baseUrl)) throw Error('Invalid provider preset URL')
  const baseUrl = endpointUrl(raw.baseUrl)
  if (raw.protocol !== 'openai' && raw.protocol !== 'anthropic') throw Error('Invalid provider preset protocol')
  const keyUrl = raw.keyUrl !== undefined ? httpsUrl(raw.keyUrl) : undefined
  if (raw.description !== undefined && (!safe(raw.description) || raw.description.length > 200)) throw Error('Invalid provider preset description')
  if (!Array.isArray(raw.models) || !raw.models.length || raw.models.length > 64) throw Error('Invalid provider preset models')
  const seen = new Set<string>()
  const models = raw.models.map(item => {
    if (!item || typeof item !== 'object' || !safe(item.id) || item.id.length > 128 || seen.has(item.id)) {
      throw Error('Invalid provider preset model')
    }
    seen.add(item.id)
    if (item.name !== undefined && (!safe(item.name) || item.name.length > 80)) throw Error('Invalid provider preset model name')
    if (item.contextWindow !== undefined && (!Number.isSafeInteger(item.contextWindow) || item.contextWindow < 16_000 || item.contextWindow > 10_000_000)) {
      throw Error('Invalid provider preset contextWindow')
    }
    return {
      id: item.id.trim(),
      ...(item.name ? { name: item.name.trim() } : {}),
      ...(item.contextWindow !== undefined ? { contextWindow: item.contextWindow } : {}),
    }
  })
  return {
    id: raw.id,
    name: raw.name.trim(),
    baseUrl,
    protocol: raw.protocol,
    ...(keyUrl ? { keyUrl } : {}),
    ...(raw.description ? { description: raw.description.trim() } : {}),
    models,
  }
}

export function pluginCommand(raw: PluginCommand): PluginCommand {
  if (!raw || typeof raw !== 'object' || typeof raw.name !== 'string' || !/^[a-z][a-z0-9_-]{0,31}$/.test(raw.name)) {
    throw Error('Invalid command name')
  }
  if (!safe(raw.description) || raw.description.length > 160) throw Error('Invalid command description')
  if (typeof raw.prompt !== 'string' || !raw.prompt.trim() || raw.prompt.length > 16000 ||
      /[\0\u202a-\u202e\u2066-\u2069]/.test(raw.prompt) || redactSecrets(raw.prompt) !== raw.prompt) {
    throw Error('Invalid command prompt')
  }
  return { name: raw.name, description: raw.description.trim(), prompt: raw.prompt }
}

export function pluginTheme(raw: PluginTheme): PluginTheme {
  if (!raw || typeof raw !== 'object' || !identifier(raw.id)) throw Error('Invalid theme id')
  if (!safe(raw.name) || raw.name.length > 40) throw Error('Invalid theme name')
  if (!raw.colors || typeof raw.colors !== 'object' || Array.isArray(raw.colors)) throw Error('Invalid theme colors')
  const entries = Object.entries(raw.colors)
  if (!entries.length || entries.length > 40) throw Error('Invalid theme colors')
  const colors: Record<string, [string, string]> = {}
  for (const [token, pair] of entries) {
    if (!/^[a-z][a-z0-9-]{0,31}$/.test(token) || !Array.isArray(pair) || pair.length !== 2 || !hexColor(pair[0]) || !hexColor(pair[1])) {
      throw Error('Invalid theme color entry')
    }
    colors[token] = [pair[0], pair[1]]
  }
  return { id: raw.id, name: raw.name.trim(), colors }
}

export function marketSource(raw: MarketSource): MarketSource {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !/^[a-z][a-z0-9_-]{0,31}$/.test(raw.id)) {
    throw Error('Invalid source id')
  }
  if (!safe(raw.name) || raw.name.length > 60) throw Error('Invalid source name')
  if (!safe(raw.url) || raw.url.length > 512) throw Error('Invalid source URL')
  const trimmed = raw.url.trim()
  const url = /^https:\/\//i.test(trimmed)
    ? httpsUrl(trimmed)
    : isAbsolute(trimmed) && !/^[\\/]{2}/.test(trimmed)
      ? trimmed
      : (() => { throw Error('Invalid source URL') })()
  return { id: raw.id, name: raw.name.trim(), url, ...(raw.builtin ? { builtin: true } : {}) }
}

export function sanitizeHarnessModels(raw: unknown): HarnessModel[] {
  if (!Array.isArray(raw)) return []
  const models: HarnessModel[] = []
  for (const item of raw.slice(0, 200)) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Partial<HarnessModel>
    if (typeof rec.slug !== 'string' || !safe(rec.slug) || rec.slug.length > 128) continue
    const name = typeof rec.name === 'string' && safe(rec.name) ? rec.name.trim().slice(0, 80) : rec.slug
    const efforts = Array.isArray(rec.efforts)
      ? rec.efforts.filter((e): e is NonNullable<HarnessModel['efforts']>[number] => typeof e === 'string' && ['off', 'low', 'medium', 'high', 'xhigh', 'max'].includes(e))
      : undefined
    const variants = rec.variants && typeof rec.variants === 'object'
      ? Object.fromEntries(Object.entries(rec.variants).filter(([k, v]) => ['off', 'low', 'medium', 'high', 'xhigh', 'max'].includes(k) && typeof v === 'string' && safe(v)))
      : undefined
    const defaultEffort = typeof rec.defaultEffort === 'string' && ['off', 'low', 'medium', 'high', 'xhigh', 'max'].includes(rec.defaultEffort)
      ? rec.defaultEffort as HarnessModel['defaultEffort'] : undefined
    const contextWindow = Number.isSafeInteger(rec.contextWindow) && Number(rec.contextWindow) >= 16_000 && Number(rec.contextWindow) <= 10_000_000
      ? Number(rec.contextWindow) : undefined
    models.push({
      slug: rec.slug,
      name,
      ...(efforts?.length ? { efforts } : {}),
      ...(variants && Object.keys(variants).length ? { variants } : {}),
      ...(defaultEffort ? { defaultEffort } : {}),
      ...(contextWindow ? { contextWindow } : {}),
    })
  }
  return models
}

/** Build a clean minimal environment for a local harness process plus its decrypted secrets. */
export function harnessProcessEnv(secret: ServiceSecret): Record<string, string> {
  const env: Record<string, string> = {}
  const allow = ['PATH', 'HOME', 'USER', 'LANG', 'TMPDIR', 'TEMP', 'TMP', 'SystemRoot', 'LOCALAPPDATA', 'APPDATA', 'USERPROFILE', 'ProgramData', 'ProgramFiles', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME']
  for (const key of allow) {
    if (process.env[key]) env[key] = process.env[key]!
  }
  if (secret.values) Object.assign(env, secret.values)
  return env
}

/** Resolve a bare command name inside a harness draft to an absolute executable path. */
export function locateHarness(draft: HarnessDraft): HarnessDraft {
  const located = locateProgram({ id: draft.id, command: draft.command, args: draft.args, ...(draft.env ? { env: draft.env } : {}) })
  if ('url' in located) throw Error('Invalid harness')
  return { ...draft, command: located.command, args: located.args }
}

/** Turn a program name such as `npx` into the file that runs. What is saved and approved never depends on the search path later. */
export function locateProgram(draft: ServiceDraft): ServiceDraft {
  if (!('command' in draft) || isAbsolute(draft.command)) return draft
  const windows = process.platform === 'win32'
  // An app opened from the macOS dock does not get the search path of the terminal.
  const folders = [...(process.env.PATH ?? '').split(windows ? ';' : ':'),
    ...(windows ? [] : ['/opt/homebrew/bin', '/usr/local/bin']), join(homedir(), '.local', 'bin')].filter(isAbsolute)
  const find = (name: string) => folders.map(folder => join(folder, name)).find(path => {
    try { accessSync(path, windows ? constants.F_OK : constants.X_OK); return executable(path) } catch { return false }
  })
  const name = draft.command.replace(windows ? /\.(?:exe|cmd)$/i : /$^/, '')
  const found = find(windows ? name + '.exe' : name)
  if (found) return { ...draft, command: found }
  // npx is a script for the command prompt on Windows. Run what it runs, without a shell.
  const node = windows && name === 'npx' && find('node.exe')
  const script = node && join(dirname(node), 'node_modules', 'npm', 'bin', 'npx-cli.js')
  if (node && script && existsSync(script)) return { ...draft, command: node, args: [script, ...draft.args] }
  throw Error('Program not found')
}

export function serviceEndpoint(server: ServiceDraft, secret: ServiceSecret): Endpoint {
  return 'url' in server ? { url: server.url, key: secret.key } : { command: server.command, args: server.args, env: secret.values }
}

/** Values that must not appear in a tool description or result. Short settings and folders are not secrets. */
export function hidden({ key, values }: ServiceSecret) {
  return [key ?? '', ...Object.values(values ?? {}).filter(value => value.length > 7 && !isAbsolute(value))].filter(Boolean)
}

export function serviceTool(raw: RemoteTool, secrets: string[] = []): ServiceTool {
  const name = raw.name
  const description = typeof raw.description === 'string' ? raw.description.replace(/\s+/g, ' ').trim().slice(0, 500) || name : name
  const parameters = toolParameters(raw.inputSchema)
  const uiUri = uiResourceUri(raw.uiResourceUri)
  const encoded = JSON.stringify({ name, description, parameters, ...(uiUri ? { uiResourceUri: uiUri } : {}) })
  if (!safe(name) || !/^[a-zA-Z0-9_.-]{1,128}$/.test(name) || !safe(description) || encoded.length > 8192 || redactSecrets(encoded) !== encoded ||
      secrets.some(secret => encoded.includes(secret))) throw Error('Unsafe schema')
  return { name, description, parameters, ...(uiUri ? { uiResourceUri: uiUri } : {}) }
}

export function toolId(server: string, tool: string) {
  const digest = createHash('sha256').update(server + '\0' + tool).digest('hex').slice(0, 10)
  return 'mcp_' + server + '_' + tool.replace(/[^a-zA-Z0-9_]/g, '_').slice(0, 20) + '_' + digest
}
