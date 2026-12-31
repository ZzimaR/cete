import type { AntigravityState, ChatGPTState } from './desktop.ts'
import { harnessIdOf, type PluginHarnessState } from './plugins.ts'
import { isPluginProviderId, official, supportsImages, type ProviderId } from './providers.ts'
import { contextWindow, defaultEffort, effortNames, nearestEffort, readEffortInfo, supportedEfforts, type Effort, type EffortCatalog, type LevelRange } from './reasoning.ts'

/** What the user changed about one model. Everything left out follows what is known about it. */
export interface ModelOptions {
  /** Shown instead of the provider's name for it. */
  name?: string
  /** The strength for agents and sessions without a choice of their own. */
  effort?: Effort
  /** Which strengths the endpoint accepts, for models Cete knows nothing about. */
  levels?: LevelRange
  /** Use the quicker service unless a session says otherwise. */
  fast?: boolean
  /** How many tokens a conversation may fill. */
  contextWindow?: number
  /** Summarize earlier steps once this percentage of the context is used. */
  compactAt?: number
  /** Whether pictures may be sent. */
  images?: boolean
}

export const compactChoices = [50, 60, 70, 80, 90] as const
export const windowRange = { min: 16_000, max: 10_000_000 } as const

/** Read options from a file or a request. Unknown and damaged values are left out. */
export function readModelOptions(value: unknown): ModelOptions | undefined {
  if (!value || typeof value !== 'object') return
  const { name, effort, levels, fast, contextWindow: window, compactAt, images } = value as Record<string, unknown>
  const label = typeof name === 'string' ? name.trim().slice(0, 60) : ''
  const options: ModelOptions = {
    ...(label ? { name: label } : {}),
    ...(typeof effort === 'string' && Object.hasOwn(effortNames, effort) ? { effort: effort as Effort } : {}),
    ...(['none', 'high', 'xhigh', 'max'].includes(levels as string) ? { levels: levels as LevelRange } : {}),
    ...(typeof fast === 'boolean' ? { fast } : {}),
    ...(Number.isSafeInteger(window) && Number(window) >= windowRange.min && Number(window) <= windowRange.max ? { contextWindow: Number(window) } : {}),
    ...(compactChoices.some(choice => choice === compactAt) ? { compactAt: Number(compactAt) } : {}),
    ...(typeof images === 'boolean' ? { images } : {}),
  }
  return Object.keys(options).length ? options : undefined
}

export interface KnownModels {
  provider?: ProviderId
  model: string
  reasoningEffort: Effort
  chatGPT?: ChatGPTState
  antigravity?: AntigravityState
  pluginHarnesses?: PluginHarnessState[]
  providerEfforts?: Record<string, EffortCatalog>
  modelOptions?: Record<string, Record<string, ModelOptions>>
}

type Catalogs = Pick<KnownModels, 'chatGPT' | 'antigravity' | 'providerEfforts'> & {
  pluginHarnesses?: readonly PluginHarnessState[]
}

/** The same catalog, user override and fallback apply when saving settings and sending a request. */
export function modelReasoning(settings: Catalogs, id: ProviderId, model: string, range?: LevelRange) {
  const chatGPTListed = id === 'chatgpt' ? settings.chatGPT?.models.find(item => item.slug === model) : undefined
  const harnessId = isPluginProviderId(id) ? harnessIdOf(id) : undefined
  const acpListed = id === 'antigravity'
    ? settings.antigravity?.models.find(item => item.slug === model)
    : harnessId
      ? settings.pluginHarnesses?.find(h => h.id === harnessId)?.models.find(item => item.slug === model)
      : undefined
  const listed = chatGPTListed ?? (acpListed ? {
    slug: acpListed.slug,
    name: acpListed.name,
    ...(acpListed.contextWindow ? { contextWindow: acpListed.contextWindow } : {}),
  } : undefined)
  const advertised = id === 'chatgpt' ? readEffortInfo(chatGPTListed) : readEffortInfo(settings.providerEfforts?.[id]?.[model])
  const levels: Effort[] = (id === 'antigravity' || isPluginProviderId(id))
    ? [...(acpListed?.efforts ?? [])]
    : supportedEfforts(id, model, range, advertised)
  const standard = acpListed?.defaultEffort ?? advertised?.defaultEffort
  const resolve = (wanted?: string) => nearestEffort(levels, wanted)
    ?? (standard && levels.includes(standard) ? standard : defaultEffort(levels, id, model))
  return { levels, listed, resolve }
}

/** Everything known about a model, with the user's changes on top. Requests and the settings page both read this. */
export function describeModel(settings: KnownModels, id: ProviderId, model: string) {
  const own = settings.modelOptions?.[id]?.[model] ?? {}
  const { listed, levels, resolve } = modelReasoning(settings, id, model, own.levels)
  // Other models of the default provider start with the strength chosen for the default model.
  const inherits = id === (settings.provider ?? official) && (id !== 'chatgpt' || model === settings.model
    || modelReasoning(settings, id, settings.model).levels.length > 0)
  const standard = resolve(inherits ? settings.reasoningEffort : undefined)
  const known = { window: listed?.contextWindow ?? contextWindow(id, model), images: supportsImages(id, model) }
  return {
    own, listed, levels, known,
    /** What the model uses when nothing was chosen for it. */
    standard,
    effort: nearestEffort(levels, own.effort) ?? standard,
    window: own.contextWindow ?? known.window,
    images: own.images ?? known.images,
    /** Only an account can offer the quicker service. */
    fast: Boolean(listed && 'fast' in listed && listed.fast),
  }
}
