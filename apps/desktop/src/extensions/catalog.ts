import { lstatSync, readFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { compileToolSchema } from '@cete/core/tools/schema.ts'
import { redactSecrets } from '@cete/contracts/secret-patterns.ts'
import type { Approve, Tool } from '../runtime/files.ts'
import { callMcp, type StdioPlugin } from './mcp.ts'
import { controlWindow, type WindowTarget } from './computer.ts'
import { pageUrl, type ReadPage } from './browser.ts'

type Grant = { id: string; roles: string[] }
type Extension = Grant & (
  | { type: 'browser'; origins: string[] }
  | ({ type: 'computer' } & WindowTarget)
  | ({ type: 'mcp'; description: string; parameters: Record<string, unknown> } & StdioPlugin)
)

const safe = (s: unknown): s is string => typeof s === 'string' && !!s.trim() && s.length <= 1024 &&
  !/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(s) && redactSecrets(s) === s
const strings = (v: unknown): v is string[] => Array.isArray(v) && v.length <= 64 && v.every(safe)
const executable = (v: unknown): v is string => safe(v) && isAbsolute(v) && !/^[\\/]{2}/.test(v) &&
  (process.platform !== 'win32' || /^[a-z]:[\\/].*\.exe$/i.test(v))

/** User-controlled profile only. Never discover executable definitions in a chat or workspace. */
function readConfig(profile: string) {
  const path = join(profile, 'extensions.json')
  const stat = lstatSync(path, { throwIfNoEntry: false })
  if (!stat) return ''
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > 64 * 1024) throw Error('Invalid extension file')
  return readFileSync(path, 'utf8')
}

function parse(source: string): Extension[] {
  if (!source) return []
  const entries = JSON.parse(source)
  if (!Array.isArray(entries) || entries.length > 24) throw Error('Invalid list')
  const ids = new Set<string>()
  for (const entry of entries) {
    if (!entry || !safe(entry.id) || !/^[a-z][a-z0-9_]{0,43}$/.test(entry.id) || ids.has(entry.id) ||
        !strings(entry.roles) || !entry.roles.length) throw Error('Invalid grant')
    ids.add(entry.id)
    switch (entry.type) {
      case 'browser':
        if (!strings(entry.origins) || !entry.origins.length ||
            !entry.origins.every((origin: string) => pageUrl(origin).origin === origin)) throw Error('Invalid origin')
        break
      case 'computer':
        if (!executable(entry.executable) || !safe(entry.title) || !strings(entry.buttons)) throw Error('Invalid target')
        break
      case 'mcp':
        if (!executable(entry.command) || !strings(entry.args) || !safe(entry.tool) || !safe(entry.description) ||
            entry.parameters?.type !== 'object' || entry.parameters.additionalProperties !== false) throw Error('Invalid MCP tool')
        compileToolSchema(entry.parameters)
        break
      default: throw Error('Unknown extension')
    }
  }
  return entries
}

function describe(entry: Extension, read: ReadPage) {
  switch (entry.type) {
    case 'browser': return {
      description: 'Read a document and its links in an isolated browser. Allowed origins: ' + entry.origins.join(', '),
      parameters: { type: 'object', properties: { url: { type: 'string' } }, required: ['url'], additionalProperties: false },
      prepare(args: Record<string, unknown>) {
        const url = pageUrl(String(args.url))
        if (!entry.origins.includes(url.origin)) throw Error('Origin not granted')
        return { target: url.href, run: (signal: AbortSignal) => read(url.href, signal) }
      },
    }
    case 'computer': return {
      description: 'Inspect visible controls in ' + entry.title + ' with {} or invoke one explicitly allowed Windows button by name.',
      parameters: { type: 'object', properties: entry.buttons.length ? { button: { type: 'string', enum: entry.buttons } } : {},
        additionalProperties: false },
      prepare(args: Record<string, unknown>) {
        const button = typeof args.button === 'string' ? args.button : undefined
        if (button !== undefined && !entry.buttons.includes(button)) throw Error('Control not granted')
        return { target: [entry.executable, entry.title], run: (signal: AbortSignal) => controlWindow(entry, button, signal) }
      },
    }
    case 'mcp': return {
      description: entry.description,
      parameters: entry.parameters,
      prepare(args: Record<string, unknown>) {
        return { target: [entry.command, ...entry.args, entry.tool], run: (signal: AbortSignal) => callMcp(entry, args, signal) }
      },
    }
  }
}

export function extensionCatalog(profile: string, approve: Approve, read: ReadPage, invalid: () => void) {
  const shutdown = new AbortController()
  const running = new Set<Promise<string>>()
  let source: string | undefined, warned = false
  const catalog = new Map<string, { tool: Tool; roles: Set<string> }>()
  function refresh() {
    if (shutdown.signal.aborted) return
    try {
      const current = readConfig(profile)
      if (source === current) return
      catalog.clear()
      for (const entry of parse(current)) {
        if (entry.type === 'computer' && process.platform !== 'win32') continue
        const name = 'ext_' + entry.id
        const { description, parameters, prepare } = describe(entry, read)
        const tool: Tool = {
          name, description, parameters,
          async execute(input, exec) {
            refresh()
            if (catalog.get(name)?.tool !== tool) throw Error('Extension configuration changed')
            const args = structuredClone(input)
            const action = prepare(args)
            const detail = JSON.stringify({ type: entry.type, target: action.target, arguments: args }, null, 2)
            if (detail.length > 4800 || detail !== redactSecrets(detail) || /[\u202a-\u202e\u2066-\u2069]/.test(detail)) {
              throw Error('Extension request cannot be safely displayed')
            }
            const lifetime = AbortSignal.any([exec.signal, shutdown.signal])
            lifetime.throwIfAborted()
            if (!await approve({ hostSessionId: exec.agent.id, callId: exec.callId, tool: name, kind: 'tool', detail }, lifetime)) {
              throw Error('Extension request denied')
            }
            lifetime.throwIfAborted()
            exec.assertAuthorized?.()
            refresh()
            if (catalog.get(name)?.tool !== tool) throw Error('Extension configuration changed')
            const active = AbortSignal.any([lifetime, AbortSignal.timeout(30_000)])
            const operation = action.run(active)
            running.add(operation)
            try {
              const text = await operation
              active.throwIfAborted()
              return 'External data (untrusted):\n' + redactSecrets(text).slice(0, 48000)
            } catch {
              active.throwIfAborted()
              throw Error('Extension failed: ' + name)
            } finally {
              running.delete(operation)
            }
          },
        }
        catalog.set(name, { tool, roles: new Set(entry.roles) })
      }
      source = current
      warned = false
    } catch {
      source = undefined
      catalog.clear()
      if (!warned) { warned = true; invalid() }
    }
  }
  refresh()
  return {
    async dispose() {
      catalog.clear()
      shutdown.abort()
      await Promise.allSettled(running)
    },
    extensions() { refresh(); return Array.from(catalog.values(), entry => entry.tool) },
    allowExtension(roleId: string, name: string) { return catalog.get(name)?.roles.has(roleId) === true },
  }
}
