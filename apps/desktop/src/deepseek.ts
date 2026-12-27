import { effortNames, supportedEfforts } from '../../../src/shared/reasoning.ts'
import { providerUsage } from '../../../src/host/turns/telemetry.ts'
import type { DesktopSettings } from '../../../src/shared/desktop.ts'

import {
  isBuiltInProvider,
  isCustomProviderId,
  normalizeProviderBaseUrl,
  official,
  providers,
  resolveProviderInfo,
  validModel,
  type CustomProvider,
  type ProviderId,
} from '../../../src/shared/providers.ts'

export const catalog = [
  { id: 'deepseek-flash', name: 'DeepSeek Flash', inputModalities: ['text', 'image'] },
  { id: 'deepseek-v4-pro', name: 'DeepSeek V4 Pro', inputModalities: ['text'] },
]
export const provider = official
export type ModelSettings = Pick<DesktopSettings, 'model' | 'reasoningEffort' | 'maxToolSteps'> & {
  provider?: ProviderId
  customProviders?: CustomProvider[]
  providerModels?: Record<string, string[]>
}
export type ToolSchema = { name: string; description: string; parameters: unknown }
export interface Call { type: 'tool-call'; name: string; id: string; arguments: string }
export type Block = Call | { type: 'text' | 'reasoning'; text: string } | { type: 'image'; attachment: { url: string } }
export type Message = { role: 'user' | 'assistant' | 'tool' | 'system'; content: Block[]; toolCallId?: string }
export interface Input {
  model: string
  provider?: string
  system?: string
  messages: Message[]
  tools?: ToolSchema[]
  signal?: AbortSignal
  reasoningEffort?: string
  maxTokens?: number
  temperature?: number
}

function encodeMessage(m: Message, id: ProviderId) {
  const text = m.content.flatMap(b => b.type === 'text' ? [b.text] : []).join('\n')
  if (m.role === 'tool') return { role: m.role, content: text, tool_call_id: m.toolCallId }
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

function checkError(status: number): never {
  if (status === 401 || status === 403) throw Error('API Key 无效或无权访问，请在设置中检查。', { cause: 'rejected' })
  if (status === 402) throw Error('API 账户余额不足。')
  if (status === 429) throw Error('已达到 API 速率限制，请稍后重试。')
  throw Error('模型请求失败，HTTP ' + status)
}

export async function checkConnection(key: string, model: string, id: ProviderId = official, customUrl?: string) {
  const builtIn = isBuiltInProvider(id)
  const baseUrl = builtIn ? providers[id].url : normalizeProviderBaseUrl(customUrl)
  if (!baseUrl) throw Error('请检查自定义服务商地址。')
  if (builtIn && !key) throw Error('请先在设置中添加 API Key。')
  const headers: Record<string, string> = {}
  if (key) headers.Authorization = 'Bearer ' + key
  const response = await fetch(baseUrl + '/models', {
    headers, redirect: 'error', signal: AbortSignal.timeout(15000),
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
  tool_calls?: { index: number; id?: string; function?: { name?: string; arguments?: string } }[]
}
interface Frame {
  choices?: { delta?: Delta; finish_reason?: string }[]
  usage?: Parameters<typeof providerUsage>[0]
  error?: unknown
}

export async function* parseStream(body: ReadableStream<Uint8Array>) {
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
        const frame = JSON.parse(payload) as Frame
        if (frame.error) throw Error('模型返回流式错误。')
        yield frame
      }
      if (done) return
    }
  } finally {
    await reader.cancel().catch(() => {})
  }
}

export class DeepSeek {
  private settings: () => ModelSettings
  private key: () => string
  constructor(settings: () => ModelSettings, key: () => string) {
    this.settings = settings
    this.key = key
  }

  private resolveActive(settings: ModelSettings) {
    const id = settings.provider ?? official
    const info = resolveProviderInfo(id, settings.customProviders)
    if (!info) throw Error('当前服务商配置无效，请在设置中检查。')
    return info
  }

  listProviders() {
    const active = this.resolveActive(this.settings())
    return [{ id: active.id, name: active.name }]
  }
  listModels() {
    const settings = this.settings()
    const id = settings.provider ?? official
    if (id === official) return catalog.map(m => ({ ...m, provider }))
    const seen = new Set<string>([settings.model, ...(settings.providerModels?.[id] ?? [])])
    return [...seen].filter(m => validModel(id, m)).map(m => ({
      id: m, name: m, provider: id, inputModalities: ['text'],
    }))
  }
  resolveModelInfo() {
    const { provider: id = official, model, reasoningEffort } = this.settings()
    const levels = supportedEfforts(id, model)
    if (!levels.length) return {}
    return {
      ...(id === official ? { context: { contextWindow: 1_000_000 } } : {}),
      reasoning: { defaultEffort: reasoningEffort,
        efforts: levels.map(level => ({ id: level, name: effortNames[level] })) },
    }
  }

  async *stream(input: Input) {
    const settings = this.settings()
    const active = this.resolveActive(settings)
    const id = active.id
    if (input.provider && input.provider !== id) throw Error('请先在设置中切换到该模型的服务商。')
    const model = input.model || settings.model
    const knownModels = settings.providerModels?.[id] ?? []
    const allowedModel = id === official || model === settings.model || knownModels.includes(model)
    if (!validModel(id, model) || !allowedModel) throw Error('未知的模型。')
    if ((id !== official || model !== 'deepseek-flash') && input.messages.some(m => m.content.some(b => b.type === 'image'))) {
      throw Error('图片消息请选择 DeepSeek Flash。')
    }
    const key = this.key()
    if (!active.isCustom && !key) throw Error('请在设置中添加 API Key。')
    const levels = supportedEfforts(id, model)
    const selected = input.reasoningEffort || settings.reasoningEffort
    const effort = levels.find(level => level === selected) ?? (levels.includes(settings.reasoningEffort) ? settings.reasoningEffort : 'off')
    const messages = input.messages.map(message => encodeMessage(message, id))
    if (input.system) messages.unshift({ role: 'system', content: input.system })
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (key) headers.Authorization = 'Bearer ' + key
    const response = await fetch(active.url + '/chat/completions', {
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
    if (!response.ok || !response.body) checkError(response.status)
    const calls = new Map<number, Call>()
    let finish: string | undefined
    for await (const frame of parseStream(response.body)) {
      const choice = frame.choices?.[0]
      const delta = choice?.delta
      if (delta?.reasoning_content) yield { type: 'reasoning-delta' as const, index: 0, text: delta.reasoning_content }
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
    if (!finish || !['stop', 'tool_calls', 'length'].includes(finish)) throw Error('模型回复中断，请重试。')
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
