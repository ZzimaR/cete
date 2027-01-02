import { retryStream, temporary, temporaryFault, temporaryStatus } from '@cete/core/runtime/retry.ts'
import { contextOverflow, type Call, type Chunk, type Input, type Message } from '@cete/core/runtime/model.ts'
export type { Block, Call, Input, Message } from '@cete/core/runtime/model.ts'
import { effortNames, nearestEffort, readEffortInfo, type EffortCatalog } from '@cete/contracts/reasoning.ts'
import { describeModel } from '@cete/contracts/model-options.ts'
import { providerUsage } from '@cete/core/turns/telemetry.ts'
import type { DesktopSettings } from '@cete/contracts/desktop.ts'
import { planPackage, type PlanSession } from '../plugins/index.ts'
import { accountPlan, localPlan, planFor } from '@cete/contracts/plans.ts'
import { anthropicHeaders, anthropicRequest, anthropicUrl, readAnthropic, ThinkingStore } from './anthropic.ts'
import { resolveGroupedModelId, type AcpHarnessSpec } from './acp.ts'
import { acpModelStream } from './acp-agent.ts'
import { harnessIdOf, pluginProviderId } from '@cete/contracts/plugins.ts'
import manifest from '../../package.json' with { type: 'json' }

import {
  isCustomProviderId,
  isPluginProviderId,
  isProvider,
  official,
  officialModels,
  providers,
  resolveProviderEndpoint,
  resolveProviderInfo,
  validModel,
  type BuiltInProviderId,
  type CustomProvider,
  type Protocol,
  type ProviderEndpoint,
  type ProviderId,
} from '@cete/contracts/providers.ts'

// Identify the client without sending machine, user or workspace identifiers.
const clientHeaders = { 'User-Agent': 'cete/' + manifest.version }

function providerHeaders(endpoint: ProviderEndpoint, key: string): Record<string, string> {
  const auth = endpoint.protocol === 'anthropic' ? anthropicHeaders(key, endpoint.isCustom)
    : key ? { Authorization: 'Bearer ' + key } : {}
  return { ...clientHeaders, ...auth }
}

type Access = (model: string, signal: AbortSignal | undefined, provider: string) => Promise<string | undefined>
export type ModelSettings = Pick<DesktopSettings, 'model' | 'reasoningEffort' | 'maxToolSteps' | 'planStates' | 'pluginHarnesses'> & Partial<Pick<DesktopSettings, 'modelOptions' | 'providerEfforts'>> & {
  provider?: ProviderId
  customProviders?: CustomProvider[]
  providerModels?: Record<string, string[]>
  enabledModels?: Record<string, string[]>
}
function encodeMessage(m: Message, id: ProviderId) {
  const text = m.content.flatMap(b => b.type === 'text' ? [b.text] : []).join('\n')
  // Chat Completions has no separate failure flag for tool results.
  if (m.role === 'tool') return { role: m.role, content: m.isError ? '[Tool failed]\n' + text : text, tool_call_id: m.toolCallId }
  if (m.role === 'user' && m.content.some(b => b.type === 'image')) {
    return { role: m.role, content: m.content.map(b => b.type === 'image'
      ? { type: 'image_url', image_url: { url: b.attachment.url } } : b) }
  }
  const calls = m.content.flatMap(b => b.type === 'tool-call'
    ? [{ id: b.id, type: 'function', function: { name: b.name, arguments: b.arguments } }] : [])
  const reasoning = m.content.flatMap(b => b.type === 'reasoning' ? [b.text] : []).join('')
  return { role: m.role, content: text,
    ...(calls.length ? { tool_calls: calls } : {}),
    ...(reasoning && !['openai', 'gemini', 'groq'].includes(id) && !isCustomProviderId(id) ? { reasoning_content: reasoning } : {}) }
}

function checkError(status: number, images = false): never {
  if (status === 401 || status === 403) throw Error('The API key is invalid or has no access. Check it in settings.', { cause: 'rejected' })
  if (status === 402) throw Error('The API account has insufficient balance.')
  if (status === 429) throw Error('The API rate limit was reached. Try again shortly.')
  if (images && [400, 404, 415, 422].includes(status)) throw Error('This model may not support images. Choose another model or remove the images. HTTP ' + status)
  throw Error('The model request failed, HTTP ' + status)
}

/** The wording differs between providers, and only a few send a stable code. */
const tooLong = /context_length_exceeded|(?:maximum|max) context|context (?:length|window|size)|prompt is too long|too many (?:input )?tokens|input (?:is )?too long/i

/** Explain a refused request, and mark it when a later attempt may succeed. */
async function refuse(response: Response, images: boolean): Promise<never> {
  const { status } = response
  const reason = [400, 413, 422, 429].includes(status) ? await response.text().catch(() => '') : ''
  if (!response.bodyUsed) await response.body?.cancel().catch(() => {})
  if (status === 413 || (status !== 429 && tooLong.test(reason))) throw contextOverflow('This conversation is too long for the model to read.')
  // Some providers also use 429 for an account without credit. Waiting does not help there.
  const spent = status === 429 && /insufficient_quota/.test(reason)
  try {
    checkError(spent ? 402 : status, images)
  } catch (error) {
    throw !spent && temporaryStatus(status) ? temporary(error as Error, response) : error
  }
}

const interrupted = () => temporary(Error('The model network connection dropped. Try again.'))

export async function checkConnection(key: string, model: string, id: ProviderId = official, customUrl?: string,
  customProtocol?: Protocol) {
  const target = resolveProviderEndpoint(id, customUrl, customProtocol)
  if (!target) throw Error('Check the custom provider\'s address.')
  if (!target.isCustom && !key) throw Error('Add an API key in settings first.')
  const response = await fetch(target.protocol === 'anthropic' ? anthropicUrl(target.url, 'models') + '?limit=1000' : target.url + '/models', {
    headers: providerHeaders(target, key), redirect: 'error', signal: AbortSignal.timeout(15000),
  })
  if (response.status === 404 || response.status === 405) return { status: 'unsupported' as const }
  if (!response.ok) checkError(response.status)
  const result = await response.json() as { data?: { id?: string; context_window?: unknown; context_length?: unknown; max_context_length?: unknown; input_token_limit?: unknown }[] }
  if (!Array.isArray(result.data)) throw Error('Invalid model list')
  const ids: string[] = []
  const effortCatalog: EffortCatalog = Object.create(null)
  const contextWindows: Record<string, number> = {}
  for (const entry of result.data) {
    const value = entry?.id
    if (typeof value !== 'string' || !validModel(id, value) || (key && value.includes(key))) continue
    ids.push(value)
    const info = target.protocol !== 'anthropic' && readEffortInfo(entry)
    if (info && ids.length <= 1000) effortCatalog[value] = info
    const rawWindow = entry.context_window ?? entry.context_length ?? entry.max_context_length ?? entry.input_token_limit
    if (Number.isSafeInteger(rawWindow) && Number(rawWindow) >= 16_000 && Number(rawWindow) <= 10_000_000) {
      contextWindows[value] = Number(rawWindow)
    }
  }
  const status = model && ids.includes(model) ? 'listed' as const : 'unlisted' as const
  return { status, models: [...new Set(ids)].slice(0, 1000).sort(),
    ...(Object.keys(effortCatalog).length ? { effortCatalog } : {}),
    ...(Object.keys(contextWindows).length ? { contextWindows } : {}) }
}

interface Delta {
  content?: string
  reasoning_content?: string
  /** The name used by OpenRouter, Ollama and LM Studio. */
  reasoning?: string
  tool_calls?: { index: number; id?: string; function?: { name?: string; arguments?: string } }[]
}
interface Frame {
  choices?: { delta?: Delta; finish_reason?: string }[]
  usage?: Parameters<typeof providerUsage>[0]
  error?: unknown
}

export async function* parseStream<T = Frame>(body: ReadableStream<Uint8Array>, raw = false) {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let pending = ''
  try {
    while (true) {
      const { done, value } = await reader.read()
      pending += decoder.decode(value, { stream: !done })
      const lines = pending.split('\n')
      pending = done ? '' : lines.pop()!
      for (const line of lines) {
        if (!line.startsWith('data:')) continue
        const payload = line.slice(5).trim()
        if (!payload) continue
        if (payload === '[DONE]') return
        let frame: Frame
        try {
          frame = JSON.parse(payload) as Frame
        } catch {
          // A dropped connection usually cuts the last line short.
          throw interrupted()
        }
        if (!raw && frame.error) {
          const error = Error('The model returned a streaming error.')
          throw temporaryFault(frame.error) ? temporary(error) : error
        }
        yield frame as T
      }
      if (done) return
    }
  } finally {
    await reader.cancel().catch(() => {})
  }
}

export interface AcpClientRuntime {
  harnesses: Record<string, AcpHarnessSpec>
  onContextWindow?: (provider: string, model: string, size: number) => void
}

/** Talks to every connected provider. The settings decide which one an agent without its own model uses. */
export class ModelClient {
  private settings: () => ModelSettings
  private key: (id: ProviderId) => string
  private access?: Access
  private acp?: AcpClientRuntime
  private sessions = new Map<string, PlanSession>()
  private thinking = new ThinkingStore()
  constructor(settings: () => ModelSettings, key: (id: ProviderId) => string, access?: Access, acp?: AcpClientRuntime) {
    this.access = access
    this.acp = acp
    this.settings = settings
    this.key = key
  }

  /** The default provider comes first and is listed even before it has a key. */
  listProviders() {
    const settings = this.settings()
    const active = settings.provider ?? official
    const connected = [
      ...(Object.keys(providers) as BuiltInProviderId[]).filter(id =>
        localPlan(id) ? Boolean(settings.planStates?.[id]?.connected && settings.planStates[id]?.models.length) : Boolean(this.key(id))),
      ...(settings.pluginHarnesses ?? []).filter(h => h.enabled && h.models.length > 0).map(h => pluginProviderId(h.id)),
      ...(settings.customProviders ?? []).map(item => item.id),
    ]
    return [...new Set<ProviderId>([active, ...connected])].flatMap(id => {
      const info = resolveProviderInfo(id, settings.customProviders, settings.pluginHarnesses)
      return info ? [{ id, name: info.name }] : []
    })
  }

  listModels(id: string = this.settings().provider ?? official) {
    const settings = this.settings()
    if (!isProvider(id, settings.customProviders, settings.pluginHarnesses)) return []
    const offered = settings.enabledModels?.[id] ?? (id === official ? officialModels.map(item => item.id)
      : [...(id === settings.provider ? [settings.model] : []), ...(settings.providerModels?.[id] ?? [])])
    return [...new Set(offered)].filter(m => validModel(id, m)).map(model => {
      const known = id === official ? officialModels.find(item => item.id === model) : undefined
      const { own, listed, images, fast } = describeModel(settings, id, model)
      return { id: model, name: own.name || listed?.name || known?.name || model, provider: id,
        ...(listed?.description ? { description: listed.description } : {}),
        ...(fast ? { fast, ...(own.fast ? { fastDefault: true } : {}) } : {}),
        inputModalities: images === undefined ? undefined : images ? ['text', 'image'] : ['text'] }
    })
  }

  resolveModelInfo(provider?: string, model = this.settings().model) {
    const settings = this.settings()
    const id = provider ?? settings.provider ?? official
    if (!isProvider(id, settings.customProviders, settings.pluginHarnesses)) return {}
    const { levels, effort, window, own: { compactAt } } = describeModel(settings, id, model)
    return {
      ...(window || compactAt ? { context: { ...(window ? { contextWindow: window } : {}), ...(compactAt ? { compactAt } : {}) } } : {}),
      ...(levels.length ? { reasoning: { defaultEffort: effort, efforts: levels.map(level => ({ id: level, name: effortNames[level] })) } } : {}),
    }
  }

  resetPlan(provider: string, client: string, action: 'refresh' | 'logout') {
    const key = JSON.stringify([provider, client])
    const session = this.sessions.get(key)
    if (!session) return
    if (action === 'logout') {
      session.controller.abort()
      this.sessions.delete(key)
    } else {
      // A late failure from before the refresh must not pause the new session.
      this.sessions.set(key, { controller: session.controller })
    }
  }

  /** One model step. A temporary failure starts the step over and is announced as a `retry` chunk. */
  stream(input: Input): AsyncIterable<Chunk> {
    const settings = this.settings()
    const provider = input.provider || settings.provider
    if (provider && accountPlan(provider)) {
      const client = settings.planStates?.[provider]?.active ?? ''
      const key = JSON.stringify([provider, client])
      const session = this.sessions.get(key) ?? { controller: new AbortController() }
      this.sessions.set(key, session)
      const signal = input.signal ? AbortSignal.any([input.signal, session.controller.signal]) : session.controller.signal
      return retryStream(() => {
        if ((this.settings().planStates?.[provider]?.active ?? '') !== client) throw Error(planFor(provider)?.loginMessage ?? 'Please sign in again.')
        return this.request({ ...input, provider, signal }, session)
      }, signal)
    }
    return retryStream(() => this.request(input), input.signal)
  }

  private async *request(input: Input, session?: PlanSession): AsyncGenerator<Chunk> {
    const settings = this.settings()
    const requested = input.provider || settings.provider || official
    const target = isProvider(requested, settings.customProviders, settings.pluginHarnesses)
      ? resolveProviderInfo(requested, settings.customProviders, settings.pluginHarnesses) : undefined
    if (!target) throw Error('This model\'s provider was removed. Choose another model.')
    const { id } = target
    const model = input.model || (id === settings.provider ? settings.model : target.model)
    const allowedModel = id === official || (id === settings.provider && model === settings.model) ||
      settings.enabledModels?.[id]?.includes(model) || settings.providerModels?.[id]?.includes(model)
    if (!validModel(id, model) || !allowedModel) throw Error('Unknown model.')
    const images = input.messages.some(m => m.content.some(b => b.type === 'image'))
    const { levels, effort: standard, ...known } = describeModel(settings, id, model)
    if (images && known.images === false) throw Error(id === official ? 'Choose DeepSeek Flash for messages with images.' : 'This model does not accept images. Switch models or remove the image.')
    const effort = nearestEffort(levels, input.reasoningEffort) ?? standard
    if (accountPlan(id)) {
      if (!settings.planStates?.[id]?.active) throw Error(planFor(id)?.loginMessage ?? 'Please sign in again.')
      const transport = planPackage(id)?.transport
      const problem = planFor(id)?.loginMessage ?? 'Please sign in again.'
      if (!session || !transport) throw Error(problem)
      yield* transport.stream(input, model, async body => {
        const token = await this.access?.(model, input.signal, id)
        transport.checkSession(session)
        if (!token) throw Error(problem)
        return fetch(target.url + transport.path, {
          method: 'POST', signal: input.signal, redirect: 'error',
          headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...body, model, store: false }),
        })
      }, parseStream, session, {
        effort: levels.length ? effort : undefined,
        fast: input.fast && known.fast,
      })
      return
    }
    if (target.protocol === 'acp') {
      const harness = this.acp?.harnesses[id]
      if (!harness) throw Error('This plugin model engine is disabled or unavailable. Check Plugins settings.')
      const harnessModels = isPluginProviderId(id)
        ? settings.pluginHarnesses?.find(h => h.id === harnessIdOf(id))?.models
        : settings.planStates?.[id]?.models
      const resolvedModel = resolveGroupedModelId(harnessModels, model, levels.length ? effort : undefined)
      yield* acpModelStream(harness, input, {
        modelId: resolvedModel,
        version: manifest.version,
        onContextWindow: size => this.acp?.onContextWindow?.(id, model, size),
      })
      return
    }
    const key = this.key(id)
    if (!target.isCustom && !key) throw Error('Add an API key for ' + target.name + ' in settings.')
    const headers = { ...providerHeaders(target, key), 'Content-Type': 'application/json' }
    if (target.protocol === 'anthropic') {
      const { body, prefix } = anthropicRequest(input, {
        model, adaptiveEffort: effort === 'off' ? undefined : effort, isCustom: target.isCustom, thinking: this.thinking,
      })
      const response = await fetch(anthropicUrl(target.url, 'messages'), {
        method: 'POST', redirect: 'error', signal: input.signal, body: JSON.stringify(body),
        headers,
      })
      if (!response.ok || !response.body) return refuse(response, images)
      yield* readAnthropic(parseStream(response.body), (call, blocks) => this.thinking.remember(call, blocks, prefix))
      return
    }
    const messages = input.messages.map(message => encodeMessage(message, id))
    if (input.system) messages.unshift({ role: 'system', content: input.system })
    const response = await fetch(target.url + '/chat/completions', {
      method: 'POST', redirect: 'error', signal: input.signal,
      headers,
      body: JSON.stringify({
        model, messages, stream: true,
        ...(id !== 'zhipu' ? { stream_options: { include_usage: true } } : {}),
        ...(input.tools?.length ? { tools: input.tools.map(({ name, description, parameters }) =>
          ({ type: 'function', function: { name, description, parameters } })) } : {}),
        ...(id === official ? {
          thinking: { type: effort === 'off' ? 'disabled' : 'enabled' },
          ...(effort !== 'off' ? { reasoning_effort: effort } : { temperature: input.temperature }),
        } : levels.length ? { reasoning_effort: effort === 'off' ? 'none' : effort } : {}),
        ...(id === 'openai' || id === 'groq'
          ? { max_completion_tokens: input.maxTokens }
          : { max_tokens: input.maxTokens }),
      }),
    })
    if (!response.ok || !response.body) return refuse(response, images)
    const calls = new Map<number, Call>()
    let finish: string | undefined
    for await (const frame of parseStream(response.body)) {
      const choice = frame.choices?.[0]
      const delta = choice?.delta
      const thought = delta?.reasoning_content || delta?.reasoning
      if (typeof thought === 'string' && thought) yield { type: 'reasoning-delta' as const, index: 0, text: thought }
      if (delta?.content) yield { type: 'text-delta' as const, index: 1, text: delta.content }
      for (const tc of delta?.tool_calls ?? []) {
        let call = calls.get(tc.index)
        if (!call) {
          call = { type: 'tool-call', id: '', name: '', arguments: '' }
          calls.set(tc.index, call)
        }
        if (tc.id) call.id = tc.id
        if (tc.function?.name) call.name += tc.function.name
        call.arguments += tc.function?.arguments ?? ''
      }
      if (frame.usage) yield { type: 'usage' as const, usage: providerUsage(frame.usage) }
      if (choice?.finish_reason) finish = choice.finish_reason
    }
    // DeepSeek ends a reply this way when its servers run out of capacity.
    if (!finish || finish === 'insufficient_system_resource') throw interrupted()
    if (finish === 'content_filter') throw Error('The provider\'s content filter blocked this reply.')
    if (!['stop', 'tool_calls', 'length'].includes(finish)) throw Error('The model ended the reply early. It is incomplete.')
    if (finish === 'tool_calls') {
      if (!calls.size) throw Error('The tool request is incomplete.')
      for (const [index, block] of calls) {
        if (!block.name || !block.id) throw Error('The tool request has no ID.')
        yield { type: 'block-end' as const, index, block }
      }
    }
    yield { type: 'finish' as const, reason: { kind: finish === 'length' ? 'max-tokens' : 'stop' } }
  }
}
