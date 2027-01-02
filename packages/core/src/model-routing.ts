import type { AvailableModelInfo, BotRecord, CeteStatusSnapshot, ModelSelection } from '@cete/contracts/types.ts'
import { official } from '@cete/contracts/providers.ts'
import { nearestEffort } from '@cete/contracts/reasoning.ts'
import type { ResolvedCeteConfig } from './config.ts'
import { customModelEndpoint, customModelEnvironmentKey } from './custom-model.ts'
import { CeteError } from './errors.ts'
import { safeGetService, type Context } from './services.ts'
import type { LlmRuntime } from './turns/protocol.ts'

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
  compactAt?: number
  reasoningEffort?: string
  fast?: boolean
}

/** DeepSeek is offered before it has a key, so that the first thing a person sees is not an empty list. */
async function missingKey(ctx: Context, provider: string): Promise<string | undefined> {
  if (provider !== official) return
  const credentials = safeGetService<{ resolve(name: string): Promise<{ value?: string } | undefined> | { value?: string } | undefined }>(ctx, 'credentials')
  if (!credentials || (await credentials.resolve('DEEPSEEK_API_KEY'))?.value?.trim()) return
  return '还没有填写 DeepSeek 的 API 密钥。'
}

/** The models of every connected provider, and what an agent without its own model uses. */
export async function listModels(ctx: Context): Promise<{
  models: AvailableModelInfo[]
  defaultSelection: ModelSelection | null
}> {
  const llm = safeGetService<LlmRuntime>(ctx, 'llm')
  const defaultMod = safeGetService<{ currentSelection?: () => ModelSelection }>(ctx, 'agentDefaultModel')
  let defaultSelection: ModelSelection | null = null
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

  const resolveCapabilities = async (providerId: string, modelId: string): Promise<Pick<AvailableModelInfo, 'reasoning' | 'contextWindow' | 'compactAt'>> => {
    if (typeof llm.resolveModelInfo !== 'function') return {}
    try {
      const info = await llm.resolveModelInfo(providerId, modelId)
      const { contextWindow, compactAt } = info?.context ?? {}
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
      return { ...(contextWindow ? { contextWindow } : {}), ...(compactAt ? { compactAt } : {}), ...(reasoning ? { reasoning } : {}) }
    } catch {
      // Adapter does not expose extended model metadata
    }
    return {}
  }

  const providers = llm.listProviders()
  const models: AvailableModelInfo[] = []
  for (const p of providers) {
    const unavailableReason = await missingKey(ctx, p.id)
    try {
      for (const m of await llm.listModels(p.id)) {
        models.push({
          provider: m.provider,
          providerName: p.name || p.id,
          id: m.id,
          name: m.name,
          ...(m.description ? { description: m.description } : {}),
          ...(m.fast ? { fast: true, ...(m.fastDefault ? { fastDefault: true } : {}) } : {}),
          supportsImages: Array.isArray(m.inputModalities) ? m.inputModalities.includes('image') : undefined,
          ...await resolveCapabilities(m.provider, m.id),
          available: !unavailableReason,
          ...(unavailableReason ? { unavailableReason } : {}),
        })
      }
    } catch {
      // Skip providers whose catalog temporarily fails
    }
  }

  // Prefer something that works over a default that cannot run.
  if (!defaultSelection || await missingKey(ctx, defaultSelection.provider)) {
    const usable = models.find(m => m.available) ?? (defaultSelection ? undefined : models[0])
    if (usable) defaultSelection = { provider: usable.provider, model: usable.id }
  }

  return { models, defaultSelection }
}

/** What an agent without its own model really uses: the setting first, then the selected provider. */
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

type RoutedMember = Pick<BotRecord, 'modelConfig'> & { name?: string; id?: string }
export type ModelCatalog = Awaited<ReturnType<typeof listModels>>

export function roomModelChoice(bot: RoutedMember, room?: BotRecord) {
  return room?.kind === 'room' && bot.id && room.memberIds.includes(bot.id) && bot.modelConfig.source !== 'custom'
    ? room.memberModels?.[bot.id] : undefined
}

/** A room's routing prompt and the actual turn must agree on the connected model and its effort. */
export function connectedModel(bot: RoutedMember, cfg: ResolvedCeteConfig, { models, defaultSelection }: ModelCatalog,
  room?: BotRecord, chosen?: string) {
  const override = roomModelChoice(bot, room)
  const mc = bot.modelConfig
  const firstReady = models.find(m => m.available) ?? models[0]
  const provider = override?.provider || mc.provider || cfg.defaultProvider || defaultSelection?.provider || firstReady?.provider || ''
  const providerDefault = defaultSelection?.provider === provider ? defaultSelection.model : undefined
  const model = override?.model || mc.model || cfg.defaultModel || providerDefault
    || models.find(m => m.provider === provider && m.available)?.id
    || models.find(m => m.provider === provider)?.id
    || ''
  const selected = models.find(m => m.provider === provider && m.id === model)
  const levels = selected?.reasoning?.efforts.map(level => level.id) ?? []
  const effort = nearestEffort(levels, chosen) ?? nearestEffort(levels, override?.reasoningEffort)
    ?? nearestEffort(levels, mc.reasoningEffort) ?? (override ? undefined : mc.reasoningEffort)
  return { provider, model, selected, levels, effort, roomModelUnavailable: !!override?.provider && !selected?.available }
}

export async function resolveModelRoute(ctx: Context, bot: RoutedMember, cfg: ResolvedCeteConfig, { purpose, effort: chosen, fast, room, catalog }: {
  room?: BotRecord
  purpose?: 'routing'
  catalog?: ModelCatalog
  /** Reasoning strength of the current session. Ignored by models that do not have it. */
  effort?: string
  /** Quicker replies in the current session. Without a value the model decides. */
  fast?: boolean
} = {}): Promise<ResolvedRoute> {
  // A legacy custom endpoint keeps its credentials and tool restrictions. Room choices
  // name connected models only and never mutate the member's own configuration.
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
    throw new CeteError('Model client is unavailable.', 'CETE_MODEL_UNAVAILABLE')
  }

  const { provider, model, selected, levels, effort: configured, roomModelUnavailable } =
    connectedModel(bot, cfg, catalog ?? await listModels(ctx), room, chosen)

  if (!provider || !model) {
    throw new CeteError(
      '还没有可用的模型，请先在设置中连接模型服务商。',
      'CETE_MODEL_UNAVAILABLE',
    )
  }

  if (roomModelUnavailable) {
    throw new CeteError('Room model unavailable. Choose another model in the room panel.', 'CETE_MODEL_UNAVAILABLE')
  }
  // Keep the short routing budget available for the actual JSON response.
  const effort = purpose === 'routing' && levels.includes('off') ? 'off' : configured
  return {
    source: 'dsh',
    provider,
    model,
    contextWindow: selected?.contextWindow,
    ...(selected?.compactAt ? { compactAt: selected.compactAt } : {}),
    ...(mc.temperature !== undefined ? { temperature: mc.temperature } : {}),
    ...(mc.maxTokens !== undefined ? { maxTokens: mc.maxTokens } : {}),
    ...(effort ? { reasoningEffort: effort } : {}),
    ...(selected?.fast && (fast ?? selected.fastDefault) ? { fast: true } : {}),
  }
}
