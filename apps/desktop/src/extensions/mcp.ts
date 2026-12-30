import { spawn } from 'node:child_process'
import { delimiter, dirname, isAbsolute } from 'node:path'
import manifest from '../../package.json' with { type: 'json' }

export interface StdioPlugin { command: string; args: string[]; tool: string }
export type Endpoint = (Omit<StdioPlugin, 'tool'> & { env?: Record<string, string> }) | { url: string; key?: string }
export interface RemoteTool {
  name: string
  description?: string
  inputSchema: Record<string, unknown>
  uiResourceUri?: string
  _meta?: Record<string, unknown>
}
export interface RemoteUiResource {
  uri: string
  mimeType: string
  html: string
}

const UI_URI_PATTERN = /^ui:\/\/[a-zA-Z0-9._:/-]{1,256}$/
const maxAppBytes = 256 * 1024

export function parseUiResourceUri(meta: unknown): string | undefined {
  if (!meta || typeof meta !== 'object') return undefined
  const rec = meta as Record<string, unknown>
  const nested = rec.ui && typeof rec.ui === 'object' ? (rec.ui as Record<string, unknown>).resourceUri : undefined
  const raw = typeof nested === 'string' ? nested : typeof rec['ui/resourceUri'] === 'string' ? rec['ui/resourceUri'] : undefined
  return raw && UI_URI_PATTERN.test(raw) ? raw : undefined
}

const modern = '2026-07-28'
const legacy = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']
const clientInfo = { name: 'cete', version: manifest.version }
const maxBytes = 1024 * 1024
const failure = () => Error('MCP transport failed')
type Frame = { jsonrpc: string; id?: number; method?: string; result?: Record<string, unknown>; error?: { code?: number } }

export function endpointUrl(raw: string) {
  const url = new URL(raw)
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (url.username || url.password || url.search || url.hash ||
      !(url.protocol === 'https:' || (local && url.protocol === 'http:'))) throw failure()
  return url.href
}

/** What a local program writes for its user, such as a missing setting. */
type Report = (text: string) => void

/** One outstanding request per channel. Notifications cannot complete a call. */
function stdio(endpoint: Extract<Endpoint, { command: string }>, stop: AbortController, report?: Report) {
  if (!isAbsolute(endpoint.command)) throw failure()
  // Folders and system settings that launchers such as npx and uvx need. Every other variable, and so every key, stays here.
  const env: NodeJS.ProcessEnv = {}
  for (const key of ['SystemRoot', 'WINDIR', 'SystemDrive', 'ComSpec', 'PATHEXT', 'ProgramFiles', 'ProgramData', 'APPDATA', 'LOCALAPPDATA',
    'USERPROFILE', 'HOME', 'USER', 'LOGNAME', 'TEMP', 'TMP', 'TMPDIR', 'LANG']) {
    if (process.env[key]) env[key] = process.env[key]
  }
  env.PATH = [dirname(endpoint.command), process.env.PATH].filter(Boolean).join(delimiter)
  const child = spawn(endpoint.command, endpoint.args, {
    shell: false, windowsHide: true, cwd: dirname(endpoint.command), env: { ...env, ...endpoint.env },
    stdio: 'pipe',
  })
  child.stderr.setEncoding('utf8').on('data', (text: string) => report?.(text))
  const failed = () => stop.abort(failure())
  child.on('error', failed).on('exit', failed)
  child.stdin.on('error', failed)
  child.stdout.on('error', failed).on('end', failed)
  let pending: { id: number; resolve: (frame: Frame) => void; reject: (error: Error) => void } | undefined
  stop.signal.addEventListener('abort', () => {
    pending?.reject(failure())
    child.stdin.destroy()
    child.stdout.destroy()
    child.kill('SIGKILL')
  }, { once: true })
  const write = (body: object) => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...body }) + '\n')
  let buffer = '', bytes = 0
  child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
    if ((bytes += Buffer.byteLength(chunk)) > maxBytes) return failed()
    buffer += chunk
    try {
      for (let end; (end = buffer.indexOf('\n')) >= 0;) {
        const line = buffer.slice(0, end)
        buffer = buffer.slice(end + 1)
        if (!line.trim()) continue
        const frame: Frame = JSON.parse(line)
        if (frame.jsonrpc !== '2.0') return failed()
        if (frame.method) {
          if (frame.id != null) write(frame.method === 'ping' ? { id: frame.id, result: {} }
            : { id: frame.id, error: { code: -32601, message: 'Unsupported method' } })
        } else {
          if (!pending || frame.id !== pending.id) return failed()
          pending.resolve(frame)
          pending = undefined
        }
      }
    } catch { failed() }
  })
  return async (body: { id?: number }) => {
    stop.signal.throwIfAborted()
    bytes = Buffer.byteLength(buffer)
    write(body)
    if (body.id === undefined) return
    const { promise, resolve, reject } = Promise.withResolvers<Frame>()
    pending = { id: body.id, resolve, reject }
    return promise
  }
}

async function readFrame(response: Response, id: number) {
  const type = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase()
  if (!response.body || !['application/json', 'text/event-stream'].includes(type ?? '')) throw failure()
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let bytes = 0, buffer = ''
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) {
        if (type !== 'application/json') throw failure()
        return JSON.parse(buffer + decoder.decode()) as Frame
      }
      if ((bytes += value.length) > maxBytes) throw failure()
      buffer += decoder.decode(value, { stream: true })
      if (type === 'application/json') continue
      const blocks = buffer.split(/\r?\n\r?\n/)
      buffer = blocks.pop()!
      for (const block of blocks) {
        const data = block.split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => line.slice(5)).join('\n').trim()
        if (!data) continue
        const frame: Frame = JSON.parse(data)
        if (frame.id === id && !frame.method) return frame
      }
    }
  } finally { await reader.cancel().catch(() => {}) }
}

function http(endpoint: { url: string; key?: string }, stop: AbortController) {
  const url = endpointUrl(endpoint.url)
  const authorization: Record<string, string> = endpoint.key ? { Authorization: 'Bearer ' + endpoint.key } : {}
  let session = '', negotiated = ''
  stop.signal.addEventListener('abort', () => {
    if (session) void fetch(url, { method: 'DELETE', headers: { ...authorization, 'MCP-Session-Id': session,
      'MCP-Protocol-Version': negotiated }, redirect: 'error', signal: AbortSignal.timeout(2000) })
      .then(r => r.body?.cancel()).catch(() => {})
  }, { once: true })
  return async (body: { method: string; params: Record<string, unknown>; id?: number }, version: string) => {
    const headers: Record<string, string> = { ...authorization, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }
    if (session) headers['MCP-Session-Id'] = session
    if (body.method !== 'initialize') headers['MCP-Protocol-Version'] = version
    if (version === modern) {
      headers['Mcp-Method'] = body.method
      if (body.method === 'tools/call') headers['Mcp-Name'] = String(body.params.name)
    }
    const response = await fetch(url, { method: 'POST', headers, redirect: 'error', signal: stop.signal,
      body: JSON.stringify({ jsonrpc: '2.0', ...body }) })
    const probing = body.method === 'server/discover'
    if ((!response.ok && !(probing && response.status === 400)) || body.id === undefined) {
      void response.body?.cancel()
      if (!response.ok) throw failure()
      return
    }
    // Legacy HTTP servers may send a plain 400 before the initialize handshake.
    const frame = await readFrame(response, body.id).catch(error => {
      if (!probing || response.status !== 400 || stop.signal.aborted) throw error
      return { id: body.id, jsonrpc: '2.0', error: { code: -32601 } } as Frame
    })
    if (body.method === 'initialize') {
      session = response.headers.get('MCP-Session-Id') ?? ''
      if (session && !/^[!-~]{1,1024}$/.test(session)) { session = ''; throw failure() }
      negotiated = String(frame.result?.protocolVersion)
    }
    return frame
  }
}

function connect(endpoint: Endpoint, stop: AbortController, report?: Report) {
  const exchange = 'url' in endpoint ? http(endpoint, stop) : stdio(endpoint, stop, report)
  let serial = 0, version = modern
  async function request(method: string, params: Record<string, unknown>) {
    const id = ++serial
    if (version === modern) params._meta = {
      'io.modelcontextprotocol/protocolVersion': modern, 'io.modelcontextprotocol/clientInfo': clientInfo,
      'io.modelcontextprotocol/clientCapabilities': {},
    }
    const frame = await exchange({ id, method, params }, version)
    if (frame?.jsonrpc !== '2.0' || frame.id !== id || frame.method) throw failure()
    if (method === 'server/discover' && frame.error && [-32601, -32600, -32602, -32000].includes(frame.error.code ?? 0)) return {}
    if (frame.error || !frame.result || typeof frame.result !== 'object') throw failure()
    return frame.result
  }
  async function discover() {
    const info = await request('server/discover', {})
    if (!info.capabilities && !info.serverInfo && !info.supportedVersions) {
      version = legacy[0]!
      const hello = await request('initialize', { protocolVersion: version, capabilities: {}, clientInfo })
      version = String(hello.protocolVersion)
      if (!legacy.includes(version) || !(hello.capabilities as { tools?: unknown })?.tools) throw failure()
      await exchange({ method: 'notifications/initialized', params: {} }, version)
    }
    const tools: RemoteTool[] = []
    let cursor: string | undefined
    for (let page = 0; page < 16; page++) {
      const result = await request('tools/list', cursor ? { cursor } : {})
      if (!Array.isArray(result.tools)) throw failure()
      for (const tool of result.tools) {
        if (typeof tool?.name === 'string' && /^[a-zA-Z0-9_.-]{1,128}$/.test(tool.name) && tool.inputSchema?.type === 'object') {
          if (tools.some(other => other.name === tool.name)) throw failure()
          const uiResourceUri = parseUiResourceUri(tool._meta)
          tools.push({
            name: tool.name,
            ...(typeof tool.description === 'string' ? { description: tool.description } : {}),
            inputSchema: tool.inputSchema,
            ...(uiResourceUri ? { uiResourceUri } : {}),
          })
        }
        if (tools.length >= 128) return tools
      }
      if (typeof result.nextCursor !== 'string' || !result.nextCursor) break
      cursor = result.nextCursor
    }
    return tools
  }
  return {
    discover,
    async call(tool: string, args: Record<string, unknown>) {
      const result = await request('tools/call', { name: tool, arguments: args })
      if (result.isError) throw failure()
      const text = Array.isArray(result.content)
        ? result.content.filter(block => block?.type === 'text' && typeof block.text === 'string').map(block => block.text).join('\n') : ''
      if (!text && !result.structuredContent) throw failure()
      return text || JSON.stringify(result.structuredContent)
    },
    async readResource(uri: string): Promise<RemoteUiResource> {
      if (!UI_URI_PATTERN.test(uri)) throw failure()
      const result = await request('resources/read', { uri })
      const contents = Array.isArray(result.contents) ? result.contents : []
      const block = contents.find((item: unknown) => {
        if (!item || typeof item !== 'object') return false
        const entry = item as { text?: unknown; mimeType?: unknown }
        const mime = typeof entry.mimeType === 'string' ? entry.mimeType.toLowerCase() : ''
        return typeof entry.text === 'string' && (!mime || mime.startsWith('text/html'))
      }) as { text: string; mimeType?: string; uri?: string } | undefined
      if (!block || Buffer.byteLength(block.text, 'utf8') > maxAppBytes) throw failure()
      return {
        uri: typeof block.uri === 'string' && UI_URI_PATTERN.test(block.uri) ? block.uri : uri,
        mimeType: typeof block.mimeType === 'string' ? block.mimeType : 'text/html',
        html: block.text,
      }
    },
  }
}

interface Channel {
  stop: AbortController
  client: ReturnType<typeof connect>
  tools?: RemoteTool[]
  idle?: NodeJS.Timeout
}

/** Serialize calls per server. A failed operation is never replayed. The next approval can reconnect. */
export class McpPool {
  private channels = new Map<string, Channel>()
  private queues = new Map<string, Promise<void>>()
  private generation = 0
  private idleMs: number
  private report?: Report
  constructor(idleMs = 60_000, report?: Report) { this.idleMs = idleMs; this.report = report }

  clear() {
    this.generation++
    for (const channel of this.channels.values()) channel.stop.abort()
    this.channels.clear()
  }

  async use<T>(id: string, endpoint: Endpoint, signal: AbortSignal,
    run: (tools: RemoteTool[], client: Channel['client']) => T | Promise<T>): Promise<T> {
    const generation = this.generation
    signal.throwIfAborted()
    const previous = this.queues.get(id)
    const gate = Promise.withResolvers<void>()
    this.queues.set(id, gate.promise)
    await previous
    let channel = this.channels.get(id)
    const abort = () => channel?.stop.abort()
    try {
      signal.throwIfAborted()
      if (generation !== this.generation) throw failure()
      if (!channel || channel.stop.signal.aborted) {
        const stop = new AbortController()
        channel = { stop, client: connect(endpoint, stop, this.report) }
        this.channels.set(id, channel)
      }
      clearTimeout(channel.idle)
      signal.addEventListener('abort', abort, { once: true })
      channel.tools ??= await channel.client.discover()
      signal.throwIfAborted()
      channel.stop.signal.throwIfAborted()
      const result = await run(channel.tools, channel.client)
      signal.throwIfAborted()
      channel.stop.signal.throwIfAborted()
      channel.idle = setTimeout(abort, this.idleMs)
      channel.idle.unref()
      return result
    } catch {
      if (generation === this.generation) abort()
      signal.throwIfAborted()
      throw failure()
    } finally {
      signal.removeEventListener('abort', abort)
      gate.resolve()
      if (this.queues.get(id) === gate.promise) this.queues.delete(id)
    }
  }
}

export async function callMcp(plugin: StdioPlugin, args: Record<string, unknown>, signal: AbortSignal) {
  const pool = new McpPool()
  try {
    return await pool.use('probe', plugin, signal, (tools, client) => {
      if (!tools.some(tool => tool.name === plugin.tool)) throw failure()
      return client.call(plugin.tool, args)
    })
  } finally { pool.clear() }
}
