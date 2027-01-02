import { spawn, type ChildProcess } from 'node:child_process'
import { tmpdir } from 'node:os'
import { createInterface } from 'node:readline'
import type { Readable, Writable } from 'node:stream'
import type { HarnessModel } from '@cete/contracts/plugins.ts'
import { validModel, type ProviderId } from '@cete/contracts/providers.ts'
import { contextWindow, effortNames, type Effort } from '@cete/contracts/reasoning.ts'
import type { ProviderUsage } from '@cete/core/turns/telemetry.ts'

const effortOrder = Object.keys(effortNames) as Effort[]
const effortRank = (effort: Effort) => effortOrder.indexOf(effort)
const variantPattern = /^(.*)-(low|medium|high|xhigh|max)$/i
const labelEffortPattern = /\s*\((Low|Medium|High|XHigh|Max)\)\s*$/i

/** Group ACP model effort variants (e.g. `foo-high` / `Foo (High)`) into clean models with native effort levels. */
export function groupAcpModels(entries: readonly { id: string; name: string }[], providerId: ProviderId): HarnessModel[] {
  const grouped = new Map<string, HarnessModel>()
  const order: string[] = []
  for (const { id, name } of entries) {
    if (!id || !validModel(providerId, id)) continue
    const match = variantPattern.exec(id)
    if (match && labelEffortPattern.test(name)) {
      const slug = match[1]!
      const effort = match[2]!.toLowerCase() as Effort
      if (validModel(providerId, slug) && effortOrder.includes(effort)) {
        let existing = grouped.get(slug)
        if (!existing) {
          existing = {
            slug,
            name: name.replace(labelEffortPattern, '').trim() || slug,
            variants: {},
            efforts: [],
            ...(contextWindow(providerId, slug) ? { contextWindow: contextWindow(providerId, slug) } : {}),
          }
          grouped.set(slug, existing)
          order.push(slug)
        }
        existing.variants![effort] = id
        if (!existing.efforts!.includes(effort)) existing.efforts!.push(effort)
        continue
      }
    }
    if (!grouped.has(id)) {
      const window = contextWindow(providerId, id)
      grouped.set(id, {
        slug: id,
        name: name.trim() || id,
        ...(window ? { contextWindow: window } : {}),
      })
      order.push(id)
    }
  }
  return order.map(slug => {
    const model = grouped.get(slug)!
    if (model.efforts?.length) {
      model.efforts.sort((a, b) => effortRank(a) - effortRank(b))
      model.defaultEffort = model.efforts.includes('medium') ? 'medium'
        : model.efforts.includes('high') ? 'high'
        : model.efforts[0]
    }
    return model
  })
}

/** Map a grouped model slug + effort back to the underlying ACP modelId. */
export function resolveGroupedModelId(models: readonly HarnessModel[] | undefined, model: string, effort?: string): string {
  const entry = models?.find(item => item.slug === model)
  if (!entry?.variants) return model
  if (effort && effort in entry.variants) return entry.variants[effort as Effort]!
  if (entry.defaultEffort && entry.variants[entry.defaultEffort]) return entry.variants[entry.defaultEffort]!
  const first = entry.efforts?.[0]
  return (first && entry.variants[first]) || model
}

/** Declarative descriptor for any stdio ACP harness (built-in now, manifest-driven in future marketplace plugins). */
export interface AcpHarnessSpec {
  id: string
  resolve(): Promise<{ command: string; args: string[]; env?: Record<string, string>; cwd?: string; release?: () => void } | undefined>
}

export type AcpContentBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; mimeType: string; data: string }

export interface AcpPermissionOption {
  optionId: string
  name: string
  kind?: string
}

export interface AcpPermissionRequest {
  sessionId: string
  toolCall?: {
    toolCallId?: string
    title?: string
    kind?: string
    rawInput?: unknown
  }
  options: AcpPermissionOption[]
}

export interface AcpToolCallEvent {
  id: string
  title: string
  kind?: string
  rawInput?: unknown
}

export interface AcpToolResultEvent {
  id: string
  status: string
  output: string
  isError: boolean
}

export interface AcpUsageEvent {
  used?: number
  size?: number
  usage?: ProviderUsage
}

export interface AcpPromptHandlers {
  onText?: (text: string) => void
  onReasoning?: (text: string) => void
  onToolCall?: (call: AcpToolCallEvent) => void
  onToolResult?: (result: AcpToolResultEvent) => void
  onUsage?: (event: AcpUsageEvent) => void
  onPermission?: (request: AcpPermissionRequest) => Promise<string | undefined>
  signal?: AbortSignal
}

export interface AcpPromptResult {
  stopReason: string
  usage?: ProviderUsage
  contextWindow?: number
}

interface PendingRpc {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined
}

function positiveInt(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined
}

export function extractAcpUsage(raw: unknown): ProviderUsage | undefined {
  const rec = asRecord(raw)
  if (!rec) return
  const input = positiveInt(rec.inputTokens ?? rec.input_tokens)
  const output = positiveInt(rec.outputTokens ?? rec.output_tokens)
  const cacheRead = positiveInt(rec.cachedReadTokens ?? rec.cached_read_tokens ?? rec.cacheReadTokens)
  const cacheWrite = positiveInt(rec.cachedWriteTokens ?? rec.cached_write_tokens ?? rec.cacheWriteTokens)
  if (input === undefined && output === undefined && cacheRead === undefined && cacheWrite === undefined) return
  return {
    ...(input !== undefined ? { inputTokens: input } : {}),
    ...(output !== undefined ? { outputTokens: output } : {}),
    ...(cacheRead !== undefined ? { cacheReadTokens: cacheRead } : {}),
    ...(cacheWrite !== undefined ? { cacheWriteTokens: cacheWrite } : {}),
  }
}

function extractText(content: unknown): string {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) return content.map(extractText).filter(Boolean).join('\n')
  const rec = asRecord(content)
  if (!rec) return ''
  if (typeof rec.text === 'string') return rec.text
  if (rec.content !== undefined) return extractText(rec.content)
  return ''
}

/** Generic Agent Client Protocol (ACP) v1 JSON-RPC 2.0 client over stdio. */
export class AcpClient {
  private input: Writable
  private teardown: () => void
  private nextId = 0
  private pending = new Map<number, PendingRpc>()
  private handlers?: AcpPromptHandlers
  private closed = false
  private stderrTail = ''
  private capabilities: Record<string, unknown> = {}

  private metaKey?: string
  private constructor(input: Writable, output: Readable, teardown: () => void, stderr?: Readable | null) {
    this.input = input
    this.teardown = teardown
    stderr?.on('data', chunk => {
      this.stderrTail = (this.stderrTail + String(chunk)).slice(-2000)
    })
    const lines = createInterface({ input: output })
    lines.on('line', line => {
      const trimmed = line.trim()
      if (!trimmed) return
      let message: Record<string, unknown>
      try { message = JSON.parse(trimmed) as Record<string, unknown> }
      catch { return }
      this.handleMessage(message)
    })
    lines.on('close', () => {
      this.failAll(Error(this.stderrTail.trim() ? 'ACP process exited: ' + this.stderrTail.trim().slice(-240) : 'ACP process exited unexpectedly.'))
    })
  }

  static fromStreams(input: Writable, output: Readable, teardown: () => void = () => {}, metaKey?: string): AcpClient {
    const client = new AcpClient(input, output, teardown)
    client.metaKey = metaKey
    return client
  }

  static spawn(command: string, args: string[], options: { cwd?: string; env?: Record<string, string>; onClose?: () => void; metaKey?: string } = {}): AcpClient {
    const child: ChildProcess = spawn(command, args, {
      cwd: options.cwd,
      env: options.env,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    let finished = false
    const done = () => {
      if (finished) return
      finished = true
      options.onClose?.()
    }
    child.once('exit', done)
    child.once('error', done)
    const client = new AcpClient(child.stdin!, child.stdout!, () => {
      try { child.stdin?.end() } catch {}
      setTimeout(() => { try { child.kill() } catch {} }, 1000).unref()
      done()
    }, child.stderr)
    client.metaKey = options.metaKey
    child.once('error', error => {
      client.failAll(error instanceof Error ? error : Error('Failed to start ACP.'))
    })
    return client
  }

  private failAll(error: Error) {
    if (this.closed) return
    this.closed = true
    for (const entry of this.pending.values()) entry.reject(error)
    this.pending.clear()
  }

  private write(payload: unknown) {
    if (this.closed) throw Error('ACP connection closed.')
    this.input.write(JSON.stringify(payload) + '\n')
  }

  private request<T = Record<string, unknown>>(method: string, params: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
    if (this.closed) return Promise.reject(Error('ACP connection closed.'))
    if (signal?.aborted) return Promise.reject(signal.reason instanceof Error ? signal.reason : Error('Aborted'))
    const id = ++this.nextId
    return new Promise<T>((resolve, reject) => {
      const onAbort = () => {
        if (!this.pending.has(id)) return
        this.pending.delete(id)
        reject(signal?.reason instanceof Error ? signal.reason : Error('Aborted'))
      }
      signal?.addEventListener('abort', onAbort, { once: true })
      this.pending.set(id, {
        resolve: value => {
          signal?.removeEventListener('abort', onAbort)
          resolve(value as T)
        },
        reject: error => {
          signal?.removeEventListener('abort', onAbort)
          reject(error)
        },
      })
      try {
        this.write({ jsonrpc: '2.0', id, method, params })
      } catch (error) {
        signal?.removeEventListener('abort', onAbort)
        this.pending.delete(id)
        reject(error instanceof Error ? error : Error('Failed to send ACP request.'))
      }
    })
  }

  private notify(method: string, params: Record<string, unknown>) {
    if (this.closed) return
    try { this.write({ jsonrpc: '2.0', method, params }) } catch {}
  }

  private handleMessage(message: Record<string, unknown>) {
    const id = message.id
    const method = typeof message.method === 'string' ? message.method : undefined

    // Response to one of our outgoing requests.
    if (!method && typeof id === 'number') {
      const entry = this.pending.get(id)
      if (!entry) return
      this.pending.delete(id)
      const err = asRecord(message.error)
      if (err) {
        entry.reject(Error(typeof err.message === 'string' ? err.message : 'ACP request failed.'))
      } else {
        entry.resolve(message.result)
      }
      return
    }

    // Server-to-client request (e.g. session/request_permission).
    if (method && id !== undefined) {
      void this.handleServerRequest(id, method, asRecord(message.params) ?? {})
      return
    }

    // Server notification (e.g. session/update).
    if (method === 'session/update') {
      const params = asRecord(message.params)
      const update = asRecord(params?.update)
      if (update) this.handleUpdate(update)
    }
  }

  private async handleServerRequest(id: unknown, method: string, params: Record<string, unknown>) {
    if (method === 'session/request_permission') {
      const rawOptions = Array.isArray(params.options) ? params.options : []
      const options: AcpPermissionOption[] = rawOptions
        .map(asRecord)
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item.optionId === 'string'))
        .map(item => ({
          optionId: String(item.optionId),
          name: typeof item.name === 'string' ? item.name : String(item.optionId),
          ...(typeof item.kind === 'string' ? { kind: item.kind } : {}),
        }))
      const tc = asRecord(params.toolCall)
      const request: AcpPermissionRequest = {
        sessionId: typeof params.sessionId === 'string' ? params.sessionId : '',
        ...(tc ? {
          toolCall: {
            ...(typeof tc.toolCallId === 'string' ? { toolCallId: tc.toolCallId } : {}),
            ...(typeof tc.title === 'string' ? { title: tc.title } : {}),
            ...(typeof tc.kind === 'string' ? { kind: tc.kind } : {}),
            ...(tc.rawInput !== undefined ? { rawInput: tc.rawInput } : {}),
          },
        } : {}),
        options,
      }
      let chosen: string | undefined
      try {
        chosen = await this.handlers?.onPermission?.(request)
      } catch {
        chosen = undefined
      }
      if (!this.closed) {
        const outcome = chosen
          ? { outcome: 'selected', optionId: chosen }
          : { outcome: 'cancelled' }
        try { this.write({ jsonrpc: '2.0', id, result: { outcome } }) } catch {}
      }
      return
    }
    if (!this.closed) {
      try { this.write({ jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not supported: ' + method } }) } catch {}
    }
  }

  private handleUpdate(update: Record<string, unknown>) {
    const kind = typeof update.sessionUpdate === 'string' ? update.sessionUpdate : ''
    if (!kind || !this.handlers) return
    if (kind === 'agent_message_chunk') {
      const text = extractText(update.content)
      if (text) this.handlers.onText?.(text)
      return
    }
    if (kind === 'agent_thought_chunk') {
      const text = extractText(update.content)
      if (text) this.handlers.onReasoning?.(text)
      return
    }
    if (kind === 'tool_call') {
      const id = typeof update.toolCallId === 'string' ? update.toolCallId : ''
      if (!id) return
      const title = typeof update.title === 'string' && update.title.trim() ? update.title.trim() : (typeof update.kind === 'string' ? update.kind : 'tool')
      this.handlers.onToolCall?.({
        id,
        title,
        ...(typeof update.kind === 'string' ? { kind: update.kind } : {}),
        ...(update.rawInput !== undefined ? { rawInput: update.rawInput } : {}),
      })
      return
    }
    if (kind === 'tool_call_update') {
      const id = typeof update.toolCallId === 'string' ? update.toolCallId : ''
      const status = typeof update.status === 'string' ? update.status : ''
      if (!id || !['completed', 'failed', 'error', 'cancelled'].includes(status)) return
      const output = extractText(update.content) || (typeof update.rawOutput === 'string' ? update.rawOutput : update.rawOutput !== undefined ? JSON.stringify(update.rawOutput) : '')
      this.handlers.onToolResult?.({
        id,
        status,
        output: output || (status === 'completed' ? 'Done.' : status),
        isError: status !== 'completed',
      })
      return
    }
    if (kind === 'usage_update') {
      const used = positiveInt(update.used)
      const size = positiveInt(update.size)
      const meta = asRecord(update._meta)
      const extra = this.metaKey ? asRecord(meta?.[this.metaKey]) : undefined
      const usage = extractAcpUsage(extra?.turnUsage ?? update.usage)
      this.handlers.onUsage?.({ ...(used !== undefined ? { used } : {}), ...(size !== undefined ? { size } : {}), ...(usage ? { usage } : {}) })
    }
  }

  get supportsSystemPromptAppend(): boolean {
    const meta = asRecord(this.capabilities._meta)
    const extra = this.metaKey ? asRecord(meta?.[this.metaKey]) : undefined
    const sp = asRecord(extra?.systemPrompt)
    return sp?.append === true
  }

  async initialize(clientVersion = '0.1.0', signal?: AbortSignal) {
    const result = await this.request('initialize', {
      protocolVersion: 1,
      clientCapabilities: {},
      clientInfo: { name: 'cete', version: clientVersion },
    }, signal)
    this.capabilities = asRecord(result?.agentCapabilities) ?? {}
    return result
  }

  async newSession(options: { cwd: string; systemPromptAppend?: string }, signal?: AbortSignal): Promise<{ sessionId: string; models?: { id: string; name: string }[] }> {
    const params: Record<string, unknown> = { cwd: options.cwd, mcpServers: [] }
    if (this.metaKey && options.systemPromptAppend && this.supportsSystemPromptAppend) {
      params._meta = { [this.metaKey]: { systemPrompt: { append: options.systemPromptAppend } } }
    }
    const result = await this.request('session/new', params, signal)
    const sessionId = typeof result?.sessionId === 'string' ? result.sessionId : ''
    if (!sessionId) throw Error('ACP did not return a valid sessionId.')
    const modelsObj = asRecord(result?.models)
    const rawAvailable = Array.isArray(modelsObj?.availableModels) ? modelsObj.availableModels : []
    const models: { id: string; name: string }[] = []
    for (const item of rawAvailable) {
      const rec = asRecord(item)
      const id = typeof rec?.modelId === 'string' ? rec.modelId.trim() : typeof rec?.id === 'string' ? rec.id.trim() : ''
      if (!id) continue
      const name = typeof rec?.name === 'string' && rec.name.trim() ? rec.name.trim() : id
      models.push({ id, name })
    }
    if (!models.length && typeof modelsObj?.currentModelId === 'string' && modelsObj.currentModelId.trim()) {
      const id = modelsObj.currentModelId.trim()
      models.push({ id, name: id })
    }
    return { sessionId, ...(models.length ? { models } : {}) }
  }

  async setModel(sessionId: string, modelId: string, signal?: AbortSignal) {
    await this.request('session/set_model', { sessionId, modelId }, signal)
  }

  async setMode(sessionId: string, modeId: string, signal?: AbortSignal) {
    try {
      await this.request('session/set_mode', { sessionId, modeId }, signal)
    } catch {
      // Some ACP servers omit session/set_mode; permission callbacks remain authoritative.
    }
  }

  async prompt(sessionId: string, prompt: AcpContentBlock[], handlers: AcpPromptHandlers): Promise<AcpPromptResult> {
    let lastUsage: ProviderUsage | undefined
    let contextWindow: number | undefined
    const onAbort = () => {
      this.notify('session/cancel', { sessionId })
    }
    handlers.signal?.addEventListener('abort', onAbort, { once: true })
    this.handlers = {
      ...handlers,
      onUsage: event => {
        if (event.size) contextWindow = event.size
        if (event.usage) lastUsage = event.usage
        handlers.onUsage?.(event)
      },
    }
    try {
      const result = await this.request('session/prompt', { sessionId, prompt }, handlers.signal)
      const usage = extractAcpUsage(result?.usage) ?? lastUsage
      const stopReason = typeof result?.stopReason === 'string' ? result.stopReason : 'end_turn'
      return { stopReason, ...(usage ? { usage } : {}), ...(contextWindow ? { contextWindow } : {}) }
    } finally {
      handlers.signal?.removeEventListener('abort', onAbort)
      this.handlers = undefined
    }
  }

  close() {
    if (this.closed) return
    this.closed = true
    for (const entry of this.pending.values()) entry.reject(Error('ACP session closed.'))
    this.pending.clear()
    this.teardown()
  }
}

/** Briefly connect to a stdio ACP harness to verify protocol support and discover its offered models. */
export async function probeAcpHarness(
  command: string,
  args: string[],
  providerId: ProviderId,
  options: { env?: Record<string, string>; signal?: AbortSignal; version?: string; onStderr?: (text: string) => void } = {},
): Promise<HarnessModel[]> {
  const client = AcpClient.spawn(command, args, {
    cwd: tmpdir(),
    env: options.env,
  })
  try {
    await client.initialize(options.version, options.signal)
    const session = await client.newSession({ cwd: tmpdir() }, options.signal)
    const raw = session.models ?? []
    if (!raw.length) return [{ slug: 'default', name: 'Default' }]
    const grouped = groupAcpModels(raw, providerId)
    return grouped.length ? grouped : [{ slug: 'default', name: 'Default' }]
  } finally {
    client.close()
  }
}
