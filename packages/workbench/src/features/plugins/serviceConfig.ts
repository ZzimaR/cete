import type { ServiceDraft } from '@cete/contracts/desktop.ts'

export interface ServiceConfig { name: string; draft: ServiceDraft; values: Record<string, string>; key?: string }

const record = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Service ids become part of tool names, so they only have small letters, digits and underscores. */
export function serviceId(name: string) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^[^a-z]+|_+$/g, '').slice(0, 20).replace(/_+$/, '')
}

function read(name: string, raw: unknown): ServiceConfig | undefined {
  if (!record(raw)) return
  const id = serviceId(name)
  if (typeof raw.url === 'string') {
    const header = Object.entries(record(raw.headers) ? raw.headers : {}).find(([key]) => key.toLowerCase() === 'authorization')?.[1]
    return { name, draft: { id, url: raw.url }, values: {}, key: typeof header === 'string' ? filled(header.replace(/^Bearer\s+/i, '')) : undefined }
  }
  if (typeof raw.command !== 'string') return
  const env = Object.entries(record(raw.env) ? raw.env : {}).map(([key, value]) => [key, filled(String(value ?? ''))] as const)
  return {
    name, values: Object.fromEntries(env),
    draft: { id, command: raw.command, args: Array.isArray(raw.args) ? raw.args.map(String) : [], ...(env.length && { env: env.map(([key]) => key) }) },
  }
}

/** Instructions leave a gap such as `${TOKEN}` or `<your key>` for the reader. */
function filled(value: string) {
  return /^(?:\$\{.*\}|<.*>|YOUR[_ -].*)$/i.test(value.trim()) ? '' : value
}

/** The JSON that MCP services publish for other apps: a list under `mcpServers` or `servers`, or a single service. */
export function readServiceConfig(text: string): ServiceConfig[] {
  let raw: unknown
  const source = text.trim().replace(/^```\w*|```$/g, '').trim().replace(/,$/, '')
  for (const candidate of [source, '{' + source + '}']) {
    try { raw = JSON.parse(candidate); break } catch { /* Often copied without the outer braces. */ }
  }
  if (!record(raw)) return []
  const list = [raw.mcpServers, raw.servers, record(raw.mcp) ? raw.mcp.servers : undefined].find(record) ?? raw
  const single = read('', list)
  return single ? [single] : Object.entries(list).flatMap(([name, item]) => read(name, item) ?? [])
}
