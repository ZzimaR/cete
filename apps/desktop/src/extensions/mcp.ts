import { spawn } from 'node:child_process'
import { dirname } from 'node:path'
import { once } from 'node:events'
import manifest from '../../package.json' with { type: 'json' }

export interface StdioPlugin {
  command: string
  args: string[]
  tool: string
}

const versions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']
const maxBytes = 1024 * 1024

/** A single approved call owns one server. No server requests, roots, sampling or environment secrets. */
export async function callMcp(plugin: StdioPlugin, args: Record<string, unknown>, signal: AbortSignal): Promise<string> {
  signal.throwIfAborted()
  const env: NodeJS.ProcessEnv = {}
  for (const key of ['SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'TMPDIR', 'LANG']) {
    if (process.env[key]) env[key] = process.env[key]
  }
  const child = spawn(plugin.command, plugin.args, {
    shell: false, windowsHide: true, cwd: dirname(plugin.command), env, stdio: ['pipe', 'pipe', 'ignore'],
  })
  const closed = once(child, 'close').catch(() => {})
  const stop = () => {
    child.stdin.destroy()
    child.stdout.destroy()
    if (!child.killed) child.kill('SIGKILL')
  }
  signal.addEventListener('abort', stop, { once: true })
  const failure = () => Error('MCP transport failed')
  let error: Error | undefined
  const fail = () => { if (!error) { error = failure(); stop() } }
  child.on('error', fail)
  child.stdin.on('error', fail)
  child.stdout.on('error', fail)
  child.stdout.setEncoding('utf8')
  const stream = child.stdout[Symbol.asyncIterator]()
  let buffer = '', bytes = 0, serial = 0
  function send(body: object) {
    signal.throwIfAborted()
    if (error || !child.stdin.writable) throw failure()
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...body }) + '\n')
  }
  async function request(method: string, params: object) {
    const id = ++serial
    send({ id, method, params })
    for (;;) {
      signal.throwIfAborted()
      const end = buffer.indexOf('\n')
      if (end === -1) {
        const { done, value } = await stream.next()
        if (done || (bytes += Buffer.byteLength(value)) > maxBytes) throw failure()
        buffer += value
        continue
      }
      const line = buffer.slice(0, end)
      buffer = buffer.slice(end + 1)
      if (!line.trim()) continue
      const frame = JSON.parse(line)
      if (frame?.jsonrpc !== '2.0') throw failure()
      if (typeof frame.method === 'string') {
        if (frame.id != null) send(frame.method === 'ping' ? { id: frame.id, result: {} }
          : { id: frame.id, error: { code: -32601, message: 'Unsupported method' } })
        continue
      }
      if (frame.id !== id || frame.error || !frame.result || typeof frame.result !== 'object') throw failure()
      return frame.result as Record<string, unknown>
    }
  }
  try {
    const hello = await request('initialize', {
      protocolVersion: versions[0], capabilities: {}, clientInfo: { name: 'cete', version: manifest.version },
    })
    if (!versions.includes(String(hello.protocolVersion)) || !(hello.capabilities as { tools?: unknown })?.tools) throw failure()
    send({ method: 'notifications/initialized' })
    let cursor: string | undefined, found = false
    for (let page = 0; page < 16; page++) {
      const list = await request('tools/list', cursor ? { cursor } : {})
      if (!Array.isArray(list.tools)) throw failure()
      if (list.tools.some(tool => tool?.name === plugin.tool && tool.inputSchema?.type === 'object')) {
        found = true
        break
      }
      if (typeof list.nextCursor !== 'string' || !list.nextCursor) break
      cursor = list.nextCursor
    }
    if (!found) throw failure()
    const result = await request('tools/call', { name: plugin.tool, arguments: args })
    if (result.isError) throw failure()
    const text = Array.isArray(result.content)
      ? result.content.filter(block => block?.type === 'text' && typeof block.text === 'string').map(block => block.text).join('\n') : ''
    if (!text && !result.structuredContent) throw failure()
    return text || JSON.stringify(result.structuredContent)
  } catch {
    signal.throwIfAborted()
    throw failure()
  } finally {
    signal.removeEventListener('abort', stop)
    child.stdin.end()
    const kill = setTimeout(stop, 400)
    await closed
    clearTimeout(kill)
  }
}
