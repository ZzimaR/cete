import { accountPlan, isPlan, localPlan, planFor } from './plans.ts'
import { isPluginProviderId, official, type ProviderId } from './providers.ts'

/** Level names are the same in every language, as the providers write them. */
export const effortNames = {
  off: 'Off', minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'XHigh', max: 'Max',
} as const
export type Effort = keyof typeof effortNames

/** The strongest level an endpoint accepts, as told by the user. `none` sends no strength at all. */
export type LevelRange = 'none' | 'high' | 'xhigh' | 'max'

/** Managed integrations own their effort controls. Other endpoints allow a manual range. */
export const levelsEditable = (provider: ProviderId) =>
  provider !== official && !isPlan(provider) && !isPluginProviderId(provider)

export interface EffortInfo {
  efforts: Effort[]
  defaultEffort?: Effort
}
export type EffortCatalog = Record<string, EffortInfo>

/** Read explicit lists only. A reasoning flag or a token budget doesn't identify supported levels. */
export function readEffortInfo(value: unknown): EffortInfo | undefined {
  if (!value || typeof value !== 'object') return
  const entry = value as Record<string, unknown>
  // DeepSeek lists thinking strengths separately from its enable/disable switch.
  const effort = entry.effort as { supported_levels?: unknown; default_level?: unknown } | undefined
  const raw = effort?.supported_levels ?? entry.supported_reasoning_levels ?? entry.supported_reasoning_efforts ?? entry.reasoning_efforts ?? entry.efforts
  if (!Array.isArray(raw) || raw.length > 64) return
  const normalize = (id: unknown) => id === 'none' ? 'off' : id
  const ids = new Set(raw.map(item => normalize(typeof item === 'string' ? item : item?.effort)))
  const efforts = (Object.keys(effortNames) as Effort[]).filter(id => ids.has(id))
  if (raw.length && !efforts.length) return
  const standard = normalize(effort?.default_level ?? entry.default_reasoning_level ?? entry.default_reasoning_effort ?? entry.reasoning_default ?? entry.defaultEffort)
  const defaultEffort = efforts.find(id => id === standard)
  return { efforts, ...(defaultEffort && { defaultEffort }) }
}

/** Only expose distinct strengths known to work on the selected endpoint. */
export function supportedEfforts(provider: ProviderId, model: string, own?: LevelRange, advertised?: EffortInfo): Effort[] {
  if (provider === official) {
    // The separate thinking toggle is absent from effort.supported_levels.
    const enabled = advertised?.efforts.filter(level => level !== 'off') ?? ['low', 'high', 'max'] as const
    return enabled.length ? ['off', ...enabled] : []
  }
  if (own && levelsEditable(provider)) {
    const all: Effort[] = ['low', 'medium', 'high', 'xhigh', 'max']
    return own === 'none' ? [] : all.slice(0, all.indexOf(own) + 1)
  }
  if (advertised) return advertised.efforts
  if (accountPlan(provider) || provider === 'openai') {
    // https://developers.openai.com/api/docs/guides/reasoning
    const levels: Effort[] = ['low', 'medium', 'high', 'xhigh', 'max']
    switch (model.replace(/-\d{4}-\d{2}-\d{2}$/, '')) {
      case 'gpt-6.3-astra':
      case 'gpt-6.2-astra':
      case 'gpt-6.2-sol':
      case 'gpt-6.1-sol':
      case 'gpt-6-astra':
        return levels
      case 'gpt-6.1-terra':
      case 'gpt-6-sol':
      case 'gpt-6-luna':
      case 'gpt-5.6':
      case 'gpt-5.6-sol':
      case 'gpt-5.6-terra':
      case 'gpt-5.6-luna':
        return ['off', ...levels]
      case 'gpt-5':
      case 'gpt-5-mini':
      case 'gpt-5-nano':
        return ['minimal', 'low', 'medium', 'high']
      case 'gpt-5.1':
        return ['off', 'low', 'medium', 'high']
      case 'o3':
      case 'o3-mini':
      case 'o4-mini':
        return ['low', 'medium', 'high']
      case 'gpt-5.2':
      case 'gpt-5.4':
      case 'gpt-5.5':
      case 'gpt-5.4-mini':
      case 'gpt-5.4-nano':
        return ['off', 'low', 'medium', 'high', 'xhigh']
      case 'gpt-5.3-codex':
      case 'gpt-5.2-codex':
        return ['low', 'medium', 'high', 'xhigh']
    }
  }
  // The Google endpoint uses the OpenAI compatibility mapping, not native thinking budgets.
  // https://ai.google.dev/gemini-api/docs/openai
  if (provider === 'gemini') {
    const base = model.replace(/^models\//, '').replace(/-(?:preview|exp)(?:-\d{2}-\d{2})?$/, '')
    switch (base) {
      case 'gemini-helium':
        return ['minimal', 'low', 'medium', 'high', 'xhigh']
      case 'gemini-4-neon':
      case 'gemini-4-hydrogen':
        return ['low', 'medium', 'high', 'xhigh']
      case 'gemini-3-flash':
      case 'gemini-3.1-flash-lite':
        return ['minimal', 'low', 'medium', 'high']
      case 'gemini-3-pro':
        return ['low', 'high']
      case 'gemini-4-carbon':
      case 'gemini-3.1-pro':
      case 'gemini-2.5-pro':
        return ['low', 'medium', 'high']
      case 'gemini-2.5-flash':
      case 'gemini-2.5-flash-lite':
        return ['off', 'low', 'medium', 'high']
    }
  }
  // MiniMax-M3 ignores the strength. https://platform.minimax.cn/docs/api-reference/text-openai-api
  if (provider === 'minimax' && /^MiniMax-(?:M4|M4-Highspeed|M3\.1-Flash)$/.test(model)) return ['low', 'medium', 'high', 'xhigh', 'max']
  if (provider === 'anthropic' && claudeThinks(model)) return ['low', 'medium', 'high', 'xhigh', 'max']
  return []
}

/** Claude models from Opus 4.7 on decide how much to think and accept every effort level. */
export function claudeThinks(model: string) {
  return /^claude-(?:opus-4-[78]|(?:opus|sonnet|haiku|fable|mythos)-[5-9])(?:-|$)/.test(model)
}

/** Claude Haiku 4.5 and models before the 4.6 generation hold 200K tokens, later ones 1M. */
export function claudeWindow(model: string) {
  return claudeThinks(model) || /^claude-(?:opus|sonnet)-4-6(?:-|$)/.test(model) ? 1_000_000 : 200_000
}

/** How many tokens a model holds, where its provider documents that. */
export function contextWindow(provider: ProviderId, model: string): number | undefined {
  if (provider === official) return 1_000_000
  if (provider === 'anthropic') return claudeWindow(model)
  if (provider === 'minimax' && /^MiniMax-M(?:3|3\.1-Flash|4|4-Highspeed)$/.test(model)) return 1_000_000
  if (localPlan(provider) || isPluginProviderId(provider)) {
    if (/^claude-/i.test(model)) return claudeWindow(model)
    if (/^gemini-/i.test(model)) return 1_048_576
    if (/^gpt-6(?:\.\d+)?(?:-[a-z0-9-]+)?$/i.test(model)) return 272_000
    if (/^gpt-5(?:\.\d+)?(?:-[a-z0-9-]+)?$/i.test(model)) return 272_000
    return planFor(provider)?.contextWindow
  }
  if (provider === 'gemini') {
    if (/^gemini-/i.test(model)) return 1_048_576
    return undefined
  }
  if (accountPlan(provider) || provider === 'openai') {
    const base = model.replace(/-\d{4}-\d{2}-\d{2}$/, '')
    if (/^gpt-6(?:\.\d+)?(?:-[a-z0-9-]+)?$/i.test(base)) return 272_000
    if (/^gpt-5\.(?:[23456])(?:-[a-z0-9-]+)?$/i.test(base)) return planFor(provider)?.contextWindow ?? 400_000
    if (/^gpt-5(?:-[a-z0-9-]+)?$/i.test(base)) return planFor(provider)?.contextWindow ?? 400_000
    if (/^gpt-4\.1(?:-[a-z0-9-]+)?$/i.test(base)) return 1_047_576
    if (/^gpt-4o(?:-[a-z0-9-]+)?$/i.test(base)) return 128_000
    if (/^o(?:3|4-mini)(?:-[a-z0-9-]+)?$/i.test(base)) return 200_000
  }
}

/** What a model uses until the user picks a strength. */
export function defaultEffort(levels: readonly Effort[], provider?: ProviderId, model = ''): Effort {
  if (accountPlan(provider) && levels.includes('medium') && !/^gpt-5\.[24](?:-|$)/.test(model)) return 'medium'
  if (levels.includes('off')) return 'off'
  return nearestEffort(levels, 'medium') ?? levels[0] ?? 'off'
}

const ladder = Object.keys(effortNames)

/**
 * The offered level closest to the wanted one, so changing models keeps the choice as far as possible.
 * A tie goes to the stronger level. Off has no neighbor: a model that always thinks uses its own default,
 * and no strength ever turns into Off. Names outside the ladder match only themselves.
 */
export function nearestEffort<T extends string>(levels: readonly T[], wanted?: string): T | undefined {
  const same = levels.find(level => level === wanted)
  if (same || !wanted) return same
  const from = ladder.indexOf(wanted)
  if (from < 1) return undefined
  const distance = (level: T) => Math.abs(ladder.indexOf(level) - from)
  return levels.filter(level => ladder.indexOf(level) > 0)
    .sort((a, b) => distance(a) - distance(b) || ladder.indexOf(b) - ladder.indexOf(a))[0]
}

/** Count only enabled levels, in catalog order. */
export function waveCount(level: string, levels: readonly string[]): number {
  const enabled = levels.filter(id => !['', 'default', 'auto', 'off', 'none', 'disabled'].includes(id.toLowerCase()))
  return Math.min(4, enabled.indexOf(level) + 1)
}
