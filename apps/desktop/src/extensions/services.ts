import { createHash } from 'node:crypto'
import { isAbsolute } from 'node:path'
import type { ServiceDraft, ServiceSummary } from '@cete/contracts/desktop.ts'
import { redactSecrets } from '@cete/contracts/secret-patterns.ts'
import { compileToolSchema } from '@cete/core/tools/schema.ts'
import { endpointUrl, type RemoteTool } from './mcp.ts'

export const safe = (s: unknown): s is string => typeof s === 'string' && !!s.trim() && s.length <= 1024 &&
  !/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(s) && redactSecrets(s) === s
export const strings = (v: unknown): v is string[] => Array.isArray(v) && v.length <= 64 && v.every(safe)
export const executable = (v: unknown): v is string => safe(v) && isAbsolute(v) && !/^[\\/]{2}/.test(v) &&
  (process.platform !== 'win32' || /^[a-z]:[\\/].*\.exe$/i.test(v))
export const identifier = (s: string) => safe(s) && /^[a-z][a-z0-9_]{0,19}$/.test(s)
export type ServiceTool = { name: string; description: string; parameters: Record<string, unknown> }
export type StoredServer = Omit<ServiceSummary, 'tools'> & ServiceDraft & { tools: ServiceTool[]; credential?: string }
export type ActiveServer = StoredServer & { key?: string }

export function serviceDraft(raw: ServiceDraft): ServiceDraft {
  if (!identifier(raw.id)) throw Error('Invalid service id')
  if ('url' in raw && safe(raw.url)) return { id: raw.id, url: endpointUrl(raw.url) }
  if ('command' in raw && executable(raw.command) && strings(raw.args)) {
    return { id: raw.id, command: raw.command, args: raw.args }
  }
  throw Error('Invalid server')
}

export function serviceTool(raw: RemoteTool, key?: string): ServiceTool {
  const name = raw.name
  const description = typeof raw.description === 'string' ? raw.description.replace(/\s+/g, ' ').trim().slice(0, 500) || name : name
  const parameters = { ...raw.inputSchema, additionalProperties: false }
  const encoded = JSON.stringify({ name, description, parameters })
  if (!safe(name) || !/^[a-zA-Z0-9_.-]{1,128}$/.test(name) || !safe(description) || raw.inputSchema.type !== 'object' ||
      encoded.length > 8192 || redactSecrets(encoded) !== encoded || (key && encoded.includes(key)) ||
      /"(?:\$ref|\$dynamicRef|pattern|patternProperties|__proto__|constructor)"\s*:/.test(encoded)) throw Error('Unsafe schema')
  compileToolSchema(parameters)
  return { name, description, parameters }
}

export function toolId(server: string, tool: string) {
  const digest = createHash('sha256').update(server + '\0' + tool).digest('hex').slice(0, 10)
  return 'mcp_' + server + '_' + tool.replace(/[^a-zA-Z0-9_]/g, '_').slice(0, 20) + '_' + digest
}
