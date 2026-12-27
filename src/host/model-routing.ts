import type { Context } from '@deepseek-ai/cordis'
import type { LlmRuntime } from '@deepseek-ai/dsh-llm'
import type { AvailableModelInfo, BotRecord, CeteStatusSnapshot } from '../shared/types.ts'
import type { ResolvedCeteConfig } from './config.ts'
import { customModelEndpoint, customModelEnvironmentKey } from './custom-model.ts'
import { CeteError } from './errors.ts'
import { safeGetService } from './services.ts'

export interface ResolvedRoute {
  meter?: import('./usage.ts').Meter
  source: 'dsh' | 'custom'
  provider: string
  model: string
  baseUrl?: string
  apiKey?: string
  temperature?: number
  maxTokens?: number
  contextWindow?: number
  reasoningEffort?: string
}

export const ACCOUNT_PROVIDER_ROUTE = 'deepseek-account'
export const OFFICIAL_PROVIDER_ROUTE = 'deepseek-official'
const OFFICIAL_API_KEY_REF = 'DEEPSEEK_API_KEY'

const DEEPSEEK_FALLBACK_CATALOG: ReadonlyArray<{ id: string; name: string; description: string; supportsImages?: boolean }> = [
  { id: 'deepseek-flash', name: 'DeepSeek-V4.1-Flash', description: '快速、低延迟、支持文本与图像', supportsImages: true },
  { id: 'deepseek-v4-pro', name: 'DeepSeek-V4-Pro', description: '更强的推理与复杂任务表现', supportsImages: false },
]

function friendlyProviderName(id: string, fallback?: string): string {
  if (id === ACCOUNT_PROVIDER_ROUTE) return 'DeepSeek 账号登录'
  if (id === OFFICIAL_PROVIDER_ROUTE) return 'DeepSeek 官方 API Key'
  return fallback && fallback.trim() ? fallback.trim() : id
}

export function isMissingCredentialError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const e = err as { code?: unknown; message?: unknown }
  if (e.code === 'MISSING_CREDENTIAL') return true
  const msg = typeof e.message === 'string' ? e.message : String(err)
  return /MISSING_CREDENTIAL|no API key for provider route/i.test(msg)
}

async function checkProviderAvailability(ctx: Context, providerId: string): Promise<{ available: boolean; unavailableReason?: string }> {
  if (providerId === OFFICIAL_PROVIDER_ROUTE) {
    const creds = safeGetService<{ resolve?: (ref: string) => Promise<{ value?: unknown } | undefined> }>(ctx, 'credentials')
    try {
      const hit = await creds?.resolve?.(OFFICIAL_API_KEY_REF)
      if (hit && typeof hit.value === 'string' && hit.value.trim()) return { available: true }
    } catch {
      // Ignore resolution errors and fall through to env check
    }
    if (process.env[OFFICIAL_API_KEY_REF]?.trim()) return { available: true }
    return { available: false, unavailableReason: '未配置 DEEPSEEK_API_KEY（可在 DSH 设置 → 模型中填写）' }
  }
  if (providerId === ACCOUNT_PROVIDER_ROUTE) {
    const account = safeGetService<{ getState?: () => Promise<{ status?: unknown } | null | undefined> }>(ctx, 'deepseekAccount')
    if (!account?.getState) return { available: false, unavailableReason: '未检测到 DeepSeek 账号服务' }
    try {
      const state = await account.getState()
      if (state?.status === 'credential-stored') return { available: true }
      return { available: false, unavailableReason: '尚未登录 DeepSeek 账号' }
    } catch {
      return { available: false, unavailableReason: '无法读取 DeepSeek 账号状态' }
    }
  }
  return { available: true }
}

/**
 * Resolve the list of available models from DSH's `ctx.llm` runtime,
 * including live credential/account availability per provider route.
 */
export async function listDshModels(ctx: Context): Promise<{
  models: AvailableModelInfo[]
  defaultSelection: { provider: string; model: string; reasoningEffort?: string } | null
}> {
  const llm = safeGetService<LlmRuntime>(ctx, 'llm')
  const defaultMod = safeGetService<{ currentSelection?: () => { provider: string; model: string; reasoningEffort?: string } }>(ctx, 'agentDefaultModel')
  let defaultSelection: { provider: string; model: string; reasoningEffort?: string } | null = null
  try {
    const sel = defaultMod?.currentSelection?.()
    if (sel?.provider && sel?.model) {
      defaultSelection = {
        provider: sel.provider,
        model: sel.model,
        ...(sel.reasoningEffort ? { reasoningEffort: String(sel.reasoningEffort) } : {}),
      }
    }
  } catch {
    // Ignore unconfigured default selection
  }

  if (!llm || typeof llm.listProviders !== 'function') {
    return { models: [], defaultSelection }
  }

  const resolveCapabilities = async (providerId: string, modelId: string): Promise<Pick<AvailableModelInfo, 'reasoning' | 'contextWindow'>> => {
    if (typeof llm.resolveModelInfo !== 'function') return {}
    try {
      const info = await llm.resolveModelInfo(providerId, modelId)
      const contextWindow = info?.context?.contextWindow
      const efforts = info?.reasoning?.efforts
      const reasoning = efforts?.length
        ? {
          efforts: efforts.map(e => ({
            id: String(e.id),
            name: e.name,
            ...(e.description ? { description: e.description } : {}),
          })),
          ...(info?.reasoning?.defaultEffort ? { defaultEffort: String(info.reasoning.defaultEffort) } : {}),
        }
        : undefined
      return { ...(contextWindow ? { contextWindow } : {}), ...(reasoning ? { reasoning } : {}) }
    } catch {
      // Adapter does not expose extended model metadata
    }
    return {}
  }

  const desktop = safeGetService(ctx, 'ceteDesktop') === true
  const providers = llm.listProviders()
  const models: AvailableModelInfo[] = []
  for (const p of providers) {
    const availability = await checkProviderAvailability(ctx, p.id)
    let added = 0
    try {
      const list = await llm.listModels(p.id)
      for (const m of list) {
        models.push({
          provider: m.provider,
          providerName: desktop ? p.name || p.id : friendlyProviderName(p.id, p.name),
          id: m.id,
          name: m.name,
          ...(m.description ? { description: m.description } : {}),
          supportsImages: Array.isArray(m.inputModalities) ? m.inputModalities.includes('image') : undefined,
          ...await resolveCapabilities(m.provider, m.id),
          available: availability.available,
          ...(availability.unavailableReason ? { unavailableReason: availability.unavailableReason } : {}),
        })
        added += 1
      }
    } catch {
      // Skip providers whose catalog temporarily fails
    }
    if (added === 0 && (p.id === OFFICIAL_PROVIDER_ROUTE || p.id === ACCOUNT_PROVIDER_ROUTE)) {
      for (const fb of DEEPSEEK_FALLBACK_CATALOG) {
        models.push({
          provider: p.id,
          providerName: desktop ? p.name || p.id : friendlyProviderName(p.id, p.name),
          id: fb.id,
          name: fb.name,
          description: fb.description,
          supportsImages: fb.supportsImages,
          ...await resolveCapabilities(p.id, fb.id),
          available: availability.available,
          ...(availability.unavailableReason ? { unavailableReason: availability.unavailableReason } : {}),
        })
      }
    }
  }

  // If DSH's default selection points to an unavailable route (e.g. deepseek-official without API key)
  // while an available route exists (e.g. deepseek-account signed in), prefer the available route!
  if (defaultSelection) {
    const defAvail = await checkProviderAvailability(ctx, defaultSelection.provider)
    if (!defAvail.available) {
      const preferred =
        models.find(m => m.provider === ACCOUNT_PROVIDER_ROUTE && m.available && m.id === defaultSelection!.model)
        ?? models.find(m => m.provider === ACCOUNT_PROVIDER_ROUTE && m.available)
        ?? models.find(m => m.available)
      if (preferred) {
        defaultSelection = { provider: preferred.provider, model: preferred.id }
      }
    }
  } else {
    const firstAvailable = models.find(m => m.provider === ACCOUNT_PROVIDER_ROUTE && m.available)
      ?? models.find(m => m.available)
      ?? models[0]
    if (firstAvailable) {
      defaultSelection = { provider: firstAvailable.provider, model: firstAvailable.id }
    }
  }

  return { models, defaultSelection }
}

/** What an agent without its own model really uses: Cete's setting first, then the DSH default. */
export function effectiveSelection(cfg: Pick<ResolvedCeteConfig, 'defaultProvider' | 'defaultModel'>, models: readonly AvailableModelInfo[],
  host: CeteStatusSnapshot['defaultSelection']): CeteStatusSnapshot['defaultSelection'] {
  if (!cfg.defaultProvider && !cfg.defaultModel) return host
  const provider = cfg.defaultProvider || host?.provider || ''
  const offered = models.filter(item => item.provider === provider)
  const model = cfg.defaultModel || (host?.provider === provider ? host.model : '')
    || (offered.find(item => item.available) ?? offered[0])?.id || ''
  if (!provider || !model) return host
  return host?.provider === provider && host.model === model ? host : { provider, model }
}

export async function resolveModelRoute(ctx: Context, bot: Pick<BotRecord, 'modelConfig'> & { name?: string }, cfg: ResolvedCeteConfig, { purpose, effort: chosen }: {
  purpose?: 'routing'
  /** Reasoning strength of the current session. Ignored by models that do not have it. */
  effort?: string
} = {}): Promise<ResolvedRoute> {
  const mc = bot.modelConfig
  if (mc.source === 'custom') {
    const baseUrl = customModelEndpoint(mc.baseUrl)
    const model = (mc.model || '').trim()
    if (!baseUrl) {
      throw new CeteError(`Bot "${bot.name}" needs a valid custom model URL.`, 'CETE_MODEL_UNAVAILABLE')
    }
    if (!model) {
      throw new CeteError(`Bot "${bot.name}" uses custom model source but has no model configured.`, 'CETE_MODEL_UNAVAILABLE')
    }
    const envKey = mc.apiKeyEnv ? customModelEnvironmentKey(mc.apiKeyEnv, baseUrl) : ''
    if (!mc.apiKey && mc.apiKeyEnv && !envKey) {
      throw new CeteError('The custom model credential reference is missing or not bound to this endpoint.', 'CETE_MODEL_UNAVAILABLE')
    }
    const apiKey = (mc.apiKey || '').trim() || envKey
    return {
      source: 'custom',
      provider: 'custom',
      model,
      baseUrl,
      ...(apiKey ? { apiKey } : {}),
      ...(mc.temperature !== undefined ? { temperature: mc.temperature } : {}),
      ...(mc.maxTokens !== undefined ? { maxTokens: mc.maxTokens } : {}),
      ...(mc.reasoningEffort ? { reasoningEffort: mc.reasoningEffort } : {}),
    }
  }

  const llm = safeGetService<LlmRuntime>(ctx, 'llm')
  if (!llm) {
    throw new CeteError('DSH LLM runtime (ctx.llm) is not mounted in this profile.', 'CETE_MODEL_UNAVAILABLE')
  }

  const { models, defaultSelection } = await listDshModels(ctx)
  const firstReady = models.find(m => m.available) ?? models[0]
  let provider = mc.provider || cfg.defaultProvider || defaultSelection?.provider || firstReady?.provider || ''

  // If explicitly or implicitly pointing at deepseek-official without API key, auto-switch to signed-in deepseek-account
  if (provider === OFFICIAL_PROVIDER_ROUTE) {
    const officialState = await checkProviderAvailability(ctx, OFFICIAL_PROVIDER_ROUTE)
    if (!officialState.available) {
      const accountState = await checkProviderAvailability(ctx, ACCOUNT_PROVIDER_ROUTE)
      if (accountState.available && llm.listProviders().some(p => p.id === ACCOUNT_PROVIDER_ROUTE)) {
        provider = ACCOUNT_PROVIDER_ROUTE
      }
    }
  }

  const providerDefault = defaultSelection?.provider === provider ? defaultSelection.model : undefined
  const model = mc.model || cfg.defaultModel || providerDefault
    || models.find(m => m.provider === provider && m.available)?.id
    || models.find(m => m.provider === provider)?.id
    || ''

  if (!provider || !model) {
    throw new CeteError(
      'No DSH model is available yet. Configure a model in DSH Settings → Models or set a custom OpenAI-compatible endpoint on this Bot.',
      'CETE_MODEL_UNAVAILABLE',
    )
  }

  const selected = models.find(m => m.provider === provider && m.id === model)
  // Keep the short routing budget available for the actual JSON response.
  const has = (level?: string) => selected?.reasoning?.efforts.some(e => e.id === level)
  const effort = purpose === 'routing' && has('off') ? 'off' : has(chosen) ? chosen : mc.reasoningEffort
  return {
    source: 'dsh',
    provider,
    model,
    contextWindow: selected?.contextWindow,
    ...(mc.temperature !== undefined ? { temperature: mc.temperature } : {}),
    ...(mc.maxTokens !== undefined ? { maxTokens: mc.maxTokens } : {}),
    ...(effort ? { reasoningEffort: effort } : {}),
  }
}
