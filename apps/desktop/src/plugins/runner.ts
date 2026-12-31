// Entry point for one signed backend. The view has a separate Chromium sandbox and no port to this worker.
import { parentPort, workerData, type MessagePort } from 'node:worker_threads'
import { compileFunction } from 'node:vm'
import { isDeepStrictEqual } from 'node:util'
import { createRequire } from 'node:module'
import { accessSync, constants, lstatSync } from 'node:fs'
import { registerPlan } from '@cete/contracts/providers.ts'
import { groupAcpModels } from '../runtime/acp.ts'
import { parseStream } from '../runtime/providers.ts'
import { validate, type PlanPackage, type PlanService } from './index.ts'
import type { BackendRequest, StreamRequest } from './wire.ts'
import type { Installed } from './channel.ts'

const parent = parentPort!
const { code, manifest, account, development, name, probe } = workerData as Omit<Installed, 'view'> &
  { account: boolean; development: boolean; name: string; probe: boolean }
registerPlan(manifest)
let sequence = 0
const waiting = new Map<number, { resolve: (value: unknown) => void; reject: () => void }>()
function ask<T>(kind: string, value: unknown): Promise<T> {
  const id = ++sequence
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve: data => resolve(data as T), reject: () => reject(Error('Unavailable plugin capability')) })
    parent.postMessage({ id, kind, value })
  })
}

// Synchronous storage calls block only this plugin. No profile path, vault handle or key crosses the boundary.
function store(kind: string, value?: string): string {
  if (!account) throw Error('Storage unavailable')
  const buffer = new SharedArrayBuffer(2 * 1024 * 1024 + 4)
  const length = new Int32Array(buffer, 0, 1)
  parent.postMessage({ kind, value, buffer })
  if (Atomics.wait(length, 0, 0, 15000) === 'timed-out' || length[0]! < 1) throw Error('Storage unavailable')
  return Buffer.from(buffer, 4, length[0]! - 1).toString('utf8')
}
const slot = 'profile'
function checkSlot(path: string) {
  if (path !== slot) throw Error('Unknown profile slot')
}
let pending: string | undefined
const files = {
  accessSync, constants, lstatSync,
  existsSync(path: string) { checkSlot(path); return store('exists') === '1' },
  readFileSync(path: string) { checkSlot(path); return store('read') },
  writeFileSync(path: string, data: string) {
    if (path !== slot + '.tmp') throw Error('Unexpected write')
    pending = data
  },
  renameSync(from: string, to: string) {
    checkSlot(to)
    if (from !== slot + '.tmp' || pending === undefined) throw Error('Unexpected write')
    store('write', pending)
    pending = undefined
  },
}
async function request(url: string, init: RequestInit = {}) {
  const { data, status } = await ask<{ data: string | null; status: number }>('fetch', { url, form: init.body?.toString(), headers: init.headers })
  return new Response(data, { status })
}
const builtins = new Set(['node:crypto', 'node:http', 'node:path', 'node:util', 'node:child_process',
  'node:events', 'node:readline', 'node:timers/promises'])
const load = createRequire(import.meta.url)
const result = { exports: {} as PlanPackage }
// compileFunction binds an SDK to verified bytes without resolving a file from the profile.
// Node backends are publisher-trusted code. This module loader is not a sandbox for untrusted JS.
const evaluate = compileFunction(code, ['module', 'exports', 'require', 'fetch'])
evaluate(result, result.exports, (id: string) => {
  if (id === 'node:fs') return files
  if (!builtins.has(id)) throw Error('Unsupported backend dependency')
  return load(id)
}, request)
const pkg = result.exports
validate(pkg, manifest.id)
if (!isDeepStrictEqual(manifest, pkg.manifest)) throw Error('Backend manifest mismatch')
let service: PlanService | undefined
if (account) {
  if (development && probe) Object.assign(globalThis, { [manifest.id + 'Probe']: () => ask('probe', null) })
  service = pkg.activate({
    file: slot, name, development, open: url => ask('open', url), group: rows => groupAcpModels(rows, manifest.id),
    seal: value => store('seal', value), decrypt: value => store('decrypt', value),
  })
}

async function stream(port: MessagePort, args: StreamRequest) {
  const controller = new AbortController()
  const session = { controller, retryAt: args.retryAt }
  const response = Promise.withResolvers<Response>()
  port.on('message', message => {
    if (message.cancel) {
      controller.abort()
      response.reject(Error('Cancelled'))
    } else response.resolve(new Response(message.body, { status: message.status, headers: message.headers }))
  })
  port.on('close', () => { controller.abort(); response.reject(Error('Cancelled')) })
  void response.promise.catch(() => {})
  try {
    const send = async (body: unknown) => {
      port.postMessage({ request: body })
      return response.promise
    }
    for await (const chunk of pkg.transport!.stream({ ...args.input, signal: controller.signal }, args.model,
      send, parseStream, session, args.options)) port.postMessage({ chunk })
    port.postMessage({ done: true })
  } catch (error) { port.postMessage({ error, retryAt: session.retryAt }) }
  finally { port.close() }
}

async function call({ method, args }: BackendRequest, port: MessagePort) {
  if (method === 'stream') return stream(port, args[0])
  let hold = false
  try {
    let value: unknown
    switch (method) {
      case 'init': value = pkg.transport?.path; break
      case 'manage': value = await service!.manage(args[0]); break
      case 'refreshModels': value = await service!.refreshModels(); break
      case 'access': value = await service!.access?.(args[0], args[1]); break
      case 'verifyActive': value = await service!.verifyActive?.(); break
      case 'recordContextWindow': value = await service!.recordContextWindow?.(args[0], args[1]); break
      case 'quota': value = await pkg.quota.read(); break
      case 'resolve': {
        const launch = await pkg.harness!.resolve()
        if (launch) {
          const { release, ...spec } = launch
          hold = true
          port.once('close', () => release?.())
          value = spec
        }
        break
      }
      default: throw Error('Unknown request')
    }
    port.postMessage({ value, state: service?.status() })
  } catch { port.postMessage({ failed: true }) }
  finally { if (!hold) port.close() }
}
parent.on('message', message => {
  if (message.port) return void call(message, message.port)
  const { id, value, failed } = message
  const job = waiting.get(id)
  waiting.delete(id)
  if (failed) job?.reject()
  else job?.resolve(value)
})
