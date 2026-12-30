import { retryStream, temporary, temporaryFault, temporaryStatus } from '@cete/core/runtime/retry.ts'
import { contextOverflow, type Call, type Chunk, type Input, type Message } from '@cete/core/runtime/model.ts'
export type { Block, Call, Input, Message } from '@cete/core/runtime/model.ts'
import { claudeWindow, defaultEffort, effortNames, nearestEffort, supportedEfforts, type Effort } from '@cete/contracts/reasoning.ts'
import { providerUsage } from '@cete/core/turns/telemetry.ts'
import type { DesktopSettings } from '@cete/contracts/desktop.ts'
import { responses, type Access, type ChatGPTSession } from './responses.ts'
import { anthropicHeaders, anthropicRequest, anthropicUrl, readAnthropic, ThinkingStore } from './anthropic.ts'
import manifest from '../../package.json' with { type: 'json' }

import {
  isCustomProviderId,
  isProvider,
  official,
  officialModels,
  providers,
  resolveProviderEndpoint,
  resolveProviderInfo,
  supportsImages,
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

export type ModelSettings = Pick<DesktopSettings, 'model' | 'reasoningEffort' | 'maxToolSteps' | 'chatGPT'> & {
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
  if (status === 401 || status === 403) throw Error('API Key 无效或无权访问，请在设置中检查。', { cause: 'rejected' })
  if (status === 402) throw Error('API 账户余额不足。')
  if (status === 429) throw Error('已达到 API 速率限制，请稍后重试。')
  if (images && [400, 404, 415, 422].includes(status)) throw Error('这个模型可能不支持图片，请换一个模型或移除图片。HTTP ' + status)
  throw Error('模型请求失败，HTTP ' + status)
}

/** The wording differs between providers, and only a few send a stable code. */
const tooLong = /context_length_exceeded|(?:maximum|max) context|context (?:length|window|size)|prompt is too long|too many (?:input )?tokens|input (?:is )?too long/i

/** Explain a refused request, and mark it when a later attempt may succeed. */
async function refuse(response: Response, images: boolean): Promise<never> {
  const { status } = response
  const reason = [400, 413, 422, 429].includes(status) ? await response.text().catch(() => '') : ''
  if (!response.bodyUsed) await response.body?.cancel().catch(() => {})
  if (status === 413 || (status !== 429 && tooLong.test(reason))) throw contextOverflow('对话内容超过了这个模型能读取的长度。')
  // Some providers also use 429 for an account without credit. Waiting does not help there.
  const spent = status === 429 && /insufficient_quota/.test(reason)
  try {
    checkError(spent ? 402 : status, images)
  } catch (error) {
    throw !spent && temporaryStatus(status) ? temporary(error as Error, response) : error
  }
}

const interrupted = () => temporary(Error('模型回复中断，请重试。'))

export async function checkConnection(key: string, model: string, id: ProviderId = official, customUrl?: string,
  customProtocol?: Protocol) {
  const target = resolveProviderEndpoint(id, customUrl, customProtocol)
  if (!target) throw Error('请检查自定义服务商地址。')
  if (!target.isCustom && !key) throw Error('请先在设置中添加 API Key。')
  const response = await fetch(target.protocol === 'anthropic' ? anthropicUrl(target.url, 'models') + '?limit=1000' : target.url + '/models', {
    headers: providerHeaders(target, key), redirect: 'error', signal: AbortSignal.timeout(15000),
  })
  if (response.status === 404 || response.status === 405) return { status: 'unsupported' as const }
  if (!response.ok) checkError(response.status)
  const result = await response.json() as { data?: { id?: string }[] }
  if (!Array.isArray(result.data)) throw Error('Invalid model list')
  const ids = result.data.map(entry => entry?.id).filter((value): value is string =>
    typeof value === 'string' && validModel(id, value) && (!key || !value.includes(key)))
  const status = model && ids.includes(model) ? 'listed' as const : 'unlisted' as const
  return { status, models: [...new Set(ids)].slice(0, 1000).sort() }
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
          const error = Error('模型返回流式错误。')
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

/** Talks to every connected provider. The settings decide which one an agent without its own model uses. */
export class ModelClient {
  private settings: () => ModelSettings
  private key: (id: ProviderId) => string
  private access?: Access
  private chatGPT = new Map<string, ChatGPTSession>()
  private thinking = new ThinkingStore()
  constructor(settings: () => ModelSettings, key: (id: ProviderId) => string, access?: Access) {
    this.access = access
    this.settings = settings
    this.key = key
  }

  /** The default provider comes first and is listed even before it has a key. */
  listProviders() {
    const settings = this.settings()
    const active = settings.provider ?? official
    const connected = [...(Object.keys(providers) as BuiltInProviderId[]).filter(id => this.key(id)),
      ...(settings.customProviders ?? []).map(item => item.id)]
    return [...new Set<ProviderId>([active, ...connected])].flatMap(id => {
      const info = resolveProviderInfo(id, settings.customProviders)
      return info ? [{ id, name: info.name }] : []
    })
  }

  listModels(id: string = this.settings().provider ?? official) {
    const settings = this.settings()
    if (!isProvider(id, settings.customProviders)) return []
    const offered = settings.enabledModels?.[id] ?? (id === official ? officialModels.map(item => item.id)
      : [...(id === settings.provider ? [settings.model] : []), ...(settings.providerModels?.[id] ?? [])])
    return [...new Set(offered)].filter(m => validModel(id, m)).map(model => {
      const known = id === official ? officialModels.find(item => item.id === model) : undefined
      const label = id === 'chatgpt' ? settings.chatGPT?.models.find(item => item.slug === model)?.name : known?.name
      const images = supportsImages(id, model)
      return { id: model, name: label || model, provider: id,
        inputModalities: known?.inputModalities ?? (images ? ['text', 'image'] : undefined) }
    })
  }

  private effortFor(id: ProviderId, model: string, wanted?: string): { levels: Effort[]; effort: Effort } {
    const settings = this.settings()
    const levels = supportedEfforts(id, model)
    const inherit = id === (settings.provider ?? official) && (id !== 'chatgpt' || supportedEfforts(id, settings.model).length > 0)
    const inherited = inherit ? settings.reasoningEffort : undefined
    return { levels, effort: nearestEffort(levels, wanted) ?? nearestEffort(levels, inherited) ?? defaultEffort(levels, id, model) }
  }

  resolveModelInfo(provider?: string, model = this.settings().model) {
    const settings = this.settings()
    const id = provider ?? settings.provider ?? official
    if (!isProvider(id, settings.customProviders)) return {}
    const { levels, effort } = this.effortFor(id, model)
    if (!levels.length) return {}
    return {
      ...(id === official ? { context: { contextWindow: 1_000_000 } } : id === 'anthropic' ? { context: { contextWindow: claudeWindow(model) } } : {}),
      reasoning: { defaultEffort: effort, efforts: levels.map(level => ({ id: level, name: effortNames[level] })) },
    }
  }

  resetChatGPT(client: string, action: 'refresh' | 'logout') {
    const session = this.chatGPT.get(client)
    if (!session) return
    if (action === 'logout') {
      session.controller.abort()
      this.chatGPT.delete(client)
    } else {
      // A late failure from before the refresh must not pause the new session.
      this.chatGPT.set(client, { controller: session.controller })
    }
  }

  /** One model step. A temporary failure starts the step over and is announced as a `retry` chunk. */
  stream(input: Input): AsyncIterable<Chunk> {
    const settings = this.settings()
    if ((input.provider || settings.provider) === 'chatgpt') {
      const client = settings.chatGPT?.active ?? ''
      const session = this.chatGPT.get(client) ?? { controller: new AbortController() }
      this.chatGPT.set(client, session)
      const signal = input.signal ? AbortSignal.any([input.signal, session.controller.signal]) : session.controller.signal
      return retryStream(() => {
        if ((this.settings().chatGPT?.active ?? '') !== client) throw Error('请重新登录 ChatGPT。')
        return this.request({ ...input, provider: 'chatgpt', signal }, session)
      }, signal)
    }
    return retryStream(() => this.request(input), input.signal)
  }

  private async *request(input: Input, session?: ChatGPTSession): AsyncGenerator<Chunk> {
    const settings = this.settings()
    const requested = input.provider || settings.provider || official
    const target = isProvider(requested, settings.customProviders) ? resolveProviderInfo(requested, settings.customProviders) : undefined
    if (!target) throw Error('这个模型的服务商已被移除，请重新选择模型。')
    const { id } = target
    const model = input.model || (id === settings.provider ? settings.model : target.model)
    const allowedModel = id === official || (id === settings.provider && model === settings.model) ||
      settings.enabledModels?.[id]?.includes(model) || settings.providerModels?.[id]?.includes(model)
    if (!validModel(id, model) || !allowedModel) throw Error('未知的模型。')
    const images = input.messages.some(m => m.content.some(b => b.type === 'image'))
    if (images && supportsImages(id, model) === false) throw Error('图片消息请选择 DeepSeek Flash。')
    const { levels, effort } = this.effortFor(id, model, input.reasoningEffort)
    if (id === 'chatgpt') {
      if (!session) throw Error('请重新登录 ChatGPT。')
      yield* responses(input, model, this.access, parseStream, session, levels.length ? effort : undefined)
      return
    }
    const key = this.key(id)
    if (!target.isCustom && !key) throw Error('请在设置中添加 ' + target.name + ' 的 API Key。')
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
        } : id === 'openai' && levels.length ? { reasoning_effort: effort === 'off' ? 'none' : effort } : {}),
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
    if (finish === 'content_filter') throw Error('服务商的内容审核拦截了这次回复。')
    if (!['stop', 'tool_calls', 'length'].includes(finish)) throw Error('模型提前结束了回复，内容不完整。')
    if (finish === 'tool_calls') {
      if (!calls.size) throw Error('工具请求不完整。')
      for (const [index, block] of calls) {
        if (!block.name || !block.id) throw Error('工具请求缺少标识。')
        yield { type: 'block-end' as const, index, block }
      }
    }
    yield { type: 'finish' as const, reason: { kind: finish === 'length' ? 'max-tokens' : 'stop' } }
  }
}
