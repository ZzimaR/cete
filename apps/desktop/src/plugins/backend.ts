import { MessageChannel, Worker } from 'node:worker_threads'
import { existsSync, lstatSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import type { PlanState } from '@cete/contracts/desktop.ts'
import type { BackendCalls, StreamEvent } from './wire.ts'
import type { Installed } from './channel.ts'
import type { PlanHost, PlanPackage, PlanService } from './index.ts'

// Do not pass application credentials, Node options or Git configuration to a backend.
function environment() {
  const env: Record<string, string> = {}
  for (const key of ['SystemRoot', 'WINDIR', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'HOME', 'TEMP', 'TMP',
    'TMPDIR', 'PATH', 'USER', 'LANG', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'ProgramData', 'ProgramFiles', 'CODEX_HOME']) {
    if (process.env[key]) env[key] = process.env[key]!
  }
  return env
}

function storage(host: PlanHost, kind: string, value: string, buffer: SharedArrayBuffer) {
  const length = new Int32Array(buffer, 0, 1)
  try {
    const { file } = host
    let data = ''
    if (kind === 'exists') data = existsSync(file) ? '1' : '0'
    else if (kind === 'read') {
      const stat = lstatSync(file)
      if (!stat.isFile() || stat.nlink !== 1 || stat.size > buffer.byteLength - 4) throw Error()
      data = readFileSync(file, 'utf8')
    } else if (kind === 'write') {
      if (typeof value !== 'string' || Buffer.byteLength(value) > buffer.byteLength - 4) throw Error()
      const temp = file + '.' + randomUUID()
      writeFileSync(temp, value, { mode: 0o600, flag: 'wx' })
      renameSync(temp, file)
    } else if (kind === 'seal') data = host.seal(value) ?? ''
    else if (kind === 'decrypt') {
      if (value !== readFileSync(file, 'utf8')) throw Error()
      data = host.decrypt(value)
    } else throw Error()
    const bytes = Buffer.from(data)
    new Uint8Array(buffer, 4).set(bytes)
    Atomics.store(length, 0, bytes.length + 1)
  } catch { Atomics.store(length, 0, -1) }
  finally { Atomics.notify(length, 0) }
}

export type Backend = { pkg: PlanPackage; service: PlanService; stop(): void }
export async function startBackend(entry: string, installed: Omit<Installed, 'view'>, host?: PlanHost): Promise<Backend> {
  const { manifest, code } = installed
  const probe = host?.development && (globalThis as Record<string, unknown>)[manifest.id + 'Probe']
  const worker = new Worker(entry, {
    env: environment(), execArgv: [], resourceLimits: { maxOldGenerationSizeMb: 128 },
    workerData: { code, manifest, account: !!host, development: host?.development, name: host?.name, probe: !!probe },
  })
  let stopped = false
  const stop = () => { if (!stopped) { stopped = true; void worker.terminate() } }
  worker.on('error', () => { console.warn('Plugin backend failed', manifest.id); stop() })
  worker.once('exit', () => { stopped = true })
  let logins = 0
  worker.on('message', async ({ id, kind, value, buffer }) => {
    if (!host || stopped) return
    if (buffer) return storage(host, kind, value, buffer)
    try {
      let result
      if (kind === 'probe' && typeof probe === 'function') result = await probe()
      else if (kind === 'open' && logins && new URL(value).origin === manifest.issuer) result = await host.open(value)
      else if (kind === 'fetch' && manifest.mode === 'account') {
        const url = new URL(value.url)
        if (url.username || url.password || url.protocol !== 'https:' ||
            (url.origin !== manifest.issuer && !url.href.startsWith(manifest.url + '/'))) throw Error()
        const response = await fetch(value.url, { headers: value.headers, redirect: 'error', signal: AbortSignal.timeout(15000),
          ...(value.form && { method: 'POST', body: new URLSearchParams(value.form) }) })
        result = { data: response.body ? await response.text() : null, status: response.status }
      } else throw Error()
      worker.postMessage({ id, value: result })
    } catch { worker.postMessage({ id, failed: true }) }
  })

  let state: PlanState = { models: [] }
  function request(method: string, ...args: unknown[]) {
    if (stopped) throw Error('Plugin stopped')
    const { port1, port2 } = new MessageChannel()
    try { worker.postMessage({ port: port2, method, args }, [port2]) }
    catch (error) {
      port1.close()
      port2.close()
      throw error
    }
    return port1
  }
  async function call<M extends keyof BackendCalls>(method: M, ...args: Parameters<BackendCalls[M]>): Promise<ReturnType<BackendCalls[M]>> {
    const port = request(method, ...args)
    const reply = Promise.withResolvers<ReturnType<BackendCalls[M]>>()
    const timeout = setTimeout(() => { port.close(); stop() }, method === 'manage' ? 240000 : 60000)
    port.once('close', () => reply.reject(Error('Plugin stopped')))
    port.once('message', message => {
      if (message.failed) return reply.reject(Error('Plugin failed'))
      if (message.state) state = message.state
      if (method === 'resolve' && message.value) reply.resolve({ ...message.value, release: () => port.close() })
      else reply.resolve(message.value)
    })
    try { return await reply.promise } finally { clearTimeout(timeout) }
  }
  const service: PlanService = {
    status: () => state,
    async manage(action) {
      if (action.kind === 'login') logins++
      try { return await call('manage', action) }
      finally { if (action.kind === 'login') logins-- }
    },
    refreshModels: () => call('refreshModels'),
    access: (client, model) => call('access', client, model),
    verifyActive: () => call('verifyActive'),
    recordContextWindow: (model, size) => call('recordContextWindow', model, size),
  }

  let path: string | undefined
  try { path = await call('init') } catch (error) { stop(); throw error }
  const pkg: PlanPackage = {
    manifest, activate: () => service,
    quota: { source: manifest.quotaSource, read: () => call('quota') },
  }
  if (manifest.mode === 'local') pkg.harness = { id: manifest.id, resolve: () => call('resolve') }
  else pkg.transport = {
    path: path!,
    checkSession: session => session.controller.signal.throwIfAborted(),
    async *stream({ signal, tools, ...rest }, model, send, _parse, session, options) {
      signal?.throwIfAborted()
      // The local tool registry also stores executors and renderers. Only send model-facing data.
      const input = { ...rest, tools: tools?.map(({ name, description, parameters }) => ({ name, description, parameters })) }
      const port = request('stream', { input, model, options, retryAt: session.retryAt })
      const queue: StreamEvent[] = []
      let next = Promise.withResolvers<void>()
      const deliver = (msg: StreamEvent) => { queue.push(msg); next.resolve() }
      const cancel = () => deliver({ error: signal?.reason ?? Error('Cancelled') })
      port.on('message', deliver)
      port.once('close', () => deliver({ error: Error('Plugin stopped') }))
      signal?.addEventListener('abort', cancel, { once: true })
      try {
        for (;;) {
          if (!queue.length) { next = Promise.withResolvers<void>(); await next.promise }
          const event = queue.shift()!
          if ('error' in event) {
            if (event.retryAt) session.retryAt = Math.max(session.retryAt ?? 0, event.retryAt)
            throw event.error
          }
          if ('done' in event) return
          if ('request' in event) {
            const { status, body, headers } = await send(event.request)
            port.postMessage({ status, body, headers: [...headers] }, body ? [body as import('node:stream/web').ReadableStream] : [])
          } else yield event.chunk
        }
      } finally {
        signal?.removeEventListener('abort', cancel)
        port.postMessage({ cancel: true })
        port.close()
      }
    },
  }
  return { pkg, service, stop }
}
