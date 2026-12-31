import { isPlan, localPlan, registerManifest, type PlanId, type PlanManifest } from './plans.ts'

/** Built-in desktop endpoints are fixed in the application, never read from a profile or model output. Names go through `t()`. */
const endpoints = {
  'deepseek-official': { name: 'DeepSeek', url: 'https://api.deepseek.com', model: 'deepseek-flash' },
  moonshot: { name: 'Moonshot AI', url: 'https://api.moonshot.cn/v1', model: 'kimi-k3.1-pro' },
  qwen: { name: '阿里云百炼（北京）', url: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus' },
  zhipu: { name: '智谱 AI', url: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-5.3-flash' },
  minimax: { name: 'MiniMax', url: 'https://api.minimax.cn/v1', model: 'MiniMax-M4' },
  siliconflow: { name: '硅基流动', url: 'https://api.siliconflow.cn/v1', model: 'Qwen/Qwen3-32B' },
  anthropic: { name: 'Anthropic', url: 'https://api.anthropic.com/v1', model: 'claude-opus-5-6' },
  openai: { name: 'OpenAI', url: 'https://api.openai.com/v1', model: 'gpt-4.1-mini' },
  gemini: { name: 'Google Gemini', url: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-helium' },
  groq: { name: 'Groq', url: 'https://api.groq.com/openai/v1', model: 'openai/gpt-oss-20b' },
  openrouter: { name: 'OpenRouter', url: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4.1-mini' },
} as const

export type BuiltInProviderId = keyof typeof endpoints | PlanId
export const providers = endpoints as typeof endpoints & Record<PlanId, { name: string; url: string; model: string }>

export function registerPlan(manifest: PlanManifest) {
  const { id, name, url } = manifest
  if (Object.hasOwn(providers, id)) throw Error('Provider already registered')
  registerManifest(manifest)
  providers[id] = { name, url, model: '' }
}
export type CustomProviderId = `custom:${string}`
export type PluginProviderId = `plugin:${string}`
export type ProviderId = BuiltInProviderId | CustomProviderId | PluginProviderId

/** The request format an endpoint understands. */
export type Protocol = 'openai' | 'anthropic' | 'acp'

export interface ProviderEndpoint {
  url: string
  protocol: Protocol
  isCustom: boolean
}

export interface CustomProvider {
  id: CustomProviderId
  name: string
  baseUrl: string
  model: string
  /** Missing in profiles saved before Anthropic endpoints were supported. */
  protocol?: Protocol
}

/** Local servers that need no key. They are saved as custom providers. */
export const localProviders = [
  { id: 'ollama', name: 'Ollama', url: 'http://localhost:11434/v1' },
  { id: 'lmstudio', name: 'LM Studio', url: 'http://localhost:1234/v1' },
] as const

export const officialModels = [
  { id: 'deepseek-flash', name: 'DeepSeek Flash', inputModalities: ['text', 'image'] },
  { id: 'deepseek-v4-pro', name: 'DeepSeek V4 Pro', inputModalities: ['text'] },
]

export const official = 'deepseek-official' as const

export function isBuiltInProvider(value: unknown): value is BuiltInProviderId {
  return typeof value === 'string' && Object.hasOwn(providers, value)
}

export function isCustomProviderId(value: unknown): value is CustomProviderId {
  return typeof value === 'string' && /^custom:[a-z0-9][a-z0-9_-]{0,47}$/.test(value)
}

export function isPluginProviderId(value: unknown): value is PluginProviderId {
  return typeof value === 'string' && /^plugin:[a-z][a-z0-9_]{0,19}$/.test(value)
}

export function isProvider(
  value: unknown,
  customProviders?: readonly CustomProvider[],
  pluginHarnesses?: readonly { id: string }[],
): value is ProviderId {
  if (isBuiltInProvider(value)) return true
  if (isCustomProviderId(value) && Array.isArray(customProviders)) {
    return customProviders.some(item => item.id === value)
  }
  if (isPluginProviderId(value) && Array.isArray(pluginHarnesses)) {
    const harnessId = value.slice('plugin:'.length)
    return pluginHarnesses.some(item => item.id === harnessId)
  }
  return false
}

/** Normalize and validate a custom provider base URL (e.g. https://api.example.com/v1). */
export function normalizeProviderBaseUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 512) return undefined
  try {
    const url = new URL(trimmed)
    if (!['http:', 'https:'].includes(url.protocol)) return undefined
    if (url.username || url.password || url.hash || url.search) return undefined
    let pathname = url.pathname.replace(/\/+$/, '')
    pathname = pathname.replace(/\/chat\/completions$/i, '').replace(/\/(?:models|messages)$/i, '')
    url.pathname = pathname
    return url.href.replace(/\/+$/, '')
  } catch {
    return undefined
  }
}

/** Resolve either a saved or draft endpoint. Built-in origins and protocols are fixed. */
export function resolveProviderEndpoint(id: ProviderId, customUrl?: unknown, customProtocol?: unknown): ProviderEndpoint | undefined {
  if (isBuiltInProvider(id)) {
    const protocol: Protocol = id === 'anthropic' ? 'anthropic' : localPlan(id) ? 'acp' : 'openai'
    return { url: providers[id]!.url, protocol, isCustom: false }
  }
  if (isPluginProviderId(id)) {
    return { url: '', protocol: 'acp', isCustom: false }
  }
  const url = normalizeProviderBaseUrl(customUrl)
  return url ? { url, protocol: customProtocol === 'anthropic' ? 'anthropic' : 'openai', isCustom: true } : undefined
}

export function resolveProviderInfo(
  id: ProviderId,
  customProviders?: readonly CustomProvider[],
  pluginHarnesses?: readonly { id: string; name: string; models?: readonly { slug: string }[] }[],
): (ProviderEndpoint & { id: ProviderId; name: string; model: string }) | undefined {
  if (isPluginProviderId(id)) {
    const harnessId = id.slice('plugin:'.length)
    const harness = pluginHarnesses?.find(item => item.id === harnessId)
    if (!harness) return undefined
    return { id, name: harness.name, model: harness.models?.[0]?.slug ?? '', url: '', protocol: 'acp', isCustom: false }
  }
  const builtIn = isBuiltInProvider(id) ? providers[id] : undefined
  const custom = builtIn ? undefined : customProviders?.find(item => item.id === id)
  const info = builtIn ?? custom
  if (!info) return undefined
  const endpoint = resolveProviderEndpoint(id, custom?.baseUrl, custom?.protocol)
  return endpoint && { id, name: info.name, model: info.model, ...endpoint }
}

/** Check the shape of a key before it is sent anywhere. An empty key means none. */
export function validKey(id: ProviderId, key: string) {
  if (isPlan(id) || isPluginProviderId(id)) return false
  if (!key) return true
  if (id === official) return /^sk-[a-zA-Z0-9_-]{12,256}$/.test(key)
  if (isCustomProviderId(id)) return /^[!-~]{1,512}$/.test(key)
  return /^[!-~]{12,512}$/.test(key)
}

export function validModel(id: ProviderId, model: string) {
  if (typeof model !== 'string') return false
  if (id === official) return officialModels.some(item => item.id === model)
  return /^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,127}$/.test(model) && !model.includes('..')
}

/** Model lists also contain models that cannot hold a conversation. */
export function isChatModel(model: string) {
  return !/embed|rerank|(?:^|[^a-z])(?:bge|tts|asr|whisper|dall-e|moderation|ocr|stable-diffusion|flux|sora|veo|imagen|wanx?\d*|cogview|cogvideox?|speech|transcribe|realtime|audio|image|video)(?:[^a-z]|$)/i.test(model)
}

const FEW_MODELS = 8

/** Tick everything for a short list. A long one starts with the recommended model only. */
export function suggestedModels(listed: readonly string[], recommended?: string): string[] {
  const chat = listed.filter(isChatModel)
  if (!chat.length) return []
  if (chat.length <= FEW_MODELS) return chat
  return [recommended && chat.includes(recommended) ? recommended : chat[0]!]
}

/** Models that can read pictures. Undefined means the provider does not say, and the request is allowed. */
export function supportsImages(provider: ProviderId, model: string): boolean | undefined {
  if (provider === official) return officialModels.find(item => item.id === model)?.inputModalities.includes('image')
  if (localPlan(provider) || isPluginProviderId(provider)) return true
  return /claude-|gpt-4o|gpt-4\.1|gpt-[56]|gemini|(?:^|[^a-z])vl(?:[^a-z]|$)|vision|llava|kimi-k[2-9]\.\d|qwen[\d.]*-omni|glm-[\d.]+v/i.test(model) || undefined
}
