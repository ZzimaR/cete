import { createHash } from 'node:crypto'
import { accessSync, constants, existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'
import type { ServiceDraft, ServiceSummary } from '@cete/contracts/desktop.ts'
import type { HarnessDraft, HarnessModel, PluginHarnessState } from '@cete/contracts/plugins.ts'
import { redactSecrets } from '@cete/contracts/secret-patterns.ts'
import { endpointUrl, type Endpoint, type RemoteTool } from './mcp.ts'
import { toolParameters } from './parameters.ts'

export const safe = (s: unknown): s is string => typeof s === 'string' && !!s.trim() && s.length <= 1024 &&
  !/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(s) && redactSecrets(s) === s
export const strings = (v: unknown): v is string[] => Array.isArray(v) && v.length <= 64 && v.every(safe)
export const executable = (v: unknown): v is string => safe(v) && isAbsolute(v) && !/^[\\/]{2}/.test(v) &&
  (process.platform !== 'win32' || /^[a-z]:[\\/].*\.exe$/i.test(v))
export const identifier = (s: string) => safe(s) && /^[a-z][a-z0-9_]{0,19}$/.test(s)
export type ServiceTool = { name: string; description: string; parameters: Record<string, unknown> }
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
  if ((executable(raw.command) || program(raw.command)) && strings(raw.args) && variables(raw.env ?? [])) {
    return {
      id: raw.id,
      name: raw.name.trim(),
      command: raw.command,
      args: raw.args,
      ...(raw.env?.length ? { env: raw.env } : {}),
      ...(raw.description ? { description: raw.description } : {}),
    }
  }
  throw Error('Invalid harness')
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
  const encoded = JSON.stringify({ name, description, parameters })
  if (!safe(name) || !/^[a-zA-Z0-9_.-]{1,128}$/.test(name) || !safe(description) || encoded.length > 8192 || redactSecrets(encoded) !== encoded ||
      secrets.some(secret => encoded.includes(secret))) throw Error('Unsafe schema')
  return { name, description, parameters }
}

export function toolId(server: string, tool: string) {
  const digest = createHash('sha256').update(server + '\0' + tool).digest('hex').slice(0, 10)
  return 'mcp_' + server + '_' + tool.replace(/[^a-zA-Z0-9_]/g, '_').slice(0, 20) + '_' + digest
}
