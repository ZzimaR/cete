import { isPluginProviderId, official, type ProviderId } from './providers.ts'

/** Level names are the same in every language, as the providers write them. */
export const effortNames = {
  off: 'Off', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'XHigh', max: 'Max',
} as const
export type Effort = keyof typeof effortNames

/** The strongest level an endpoint accepts, as told by the user. `none` sends no strength at all. */
export type LevelRange = 'none' | 'high' | 'xhigh' | 'max'

/** Only DeepSeek, ChatGPT, Antigravity and ACP harnesses have a complete list of levels. Elsewhere the user may know more than Cete. */
export const levelsEditable = (provider: ProviderId) =>
  provider !== official && provider !== 'chatgpt' && provider !== 'antigravity' && !isPluginProviderId(provider)

/** Only expose distinct strengths known to work on the selected endpoint. */
export function supportedEfforts(provider: ProviderId, model: string, own?: LevelRange): Effort[] {
  if (provider === official) return ['off', 'low', 'high', 'max']
  if (own && levelsEditable(provider)) {
    const all: Effort[] = ['low', 'medium', 'high', 'xhigh', 'max']
    return own === 'none' ? [] : all.slice(0, all.indexOf(own) + 1)
  }
  if (provider === 'chatgpt') {
    // Only expose controls for documented Responses models returned by the account.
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
      case 'gpt-5.5':
      case 'gpt-5.4-mini':
      case 'gpt-5.4-nano':
        return ['off', 'low', 'medium', 'high', 'xhigh']
      case 'gpt-5.3-codex':
      case 'gpt-5.2-codex':
        return ['low', 'medium', 'high', 'xhigh']
    }
  }
  if ((provider === 'openai' || provider === 'chatgpt') && /^gpt-5\.(2|4)(?:-\d{4}-\d{2}-\d{2})?$/.test(model)) {
    return ['off', 'low', 'medium', 'high', 'xhigh']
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
  if (provider === 'antigravity' || isPluginProviderId(provider)) {
    if (/^claude-/i.test(model)) return claudeWindow(model)
    if (/^gemini-/i.test(model)) return 1_048_576
    if (/^gpt-6(?:\.\d+)?(?:-[a-z0-9-]+)?$/i.test(model)) return 272_000
    if (/^gpt-5(?:\.\d+)?(?:-[a-z0-9-]+)?$/i.test(model)) return 272_000
    return provider === 'antigravity' ? 1_048_576 : undefined
  }
  if (provider === 'gemini') {
    if (/^gemini-/i.test(model)) return 1_048_576
    return undefined
  }
  if (provider === 'chatgpt' || provider === 'openai') {
    const base = model.replace(/-\d{4}-\d{2}-\d{2}$/, '')
    if (/^gpt-6(?:\.\d+)?(?:-[a-z0-9-]+)?$/i.test(base)) return 272_000
    if (/^gpt-5\.(?:[23456])(?:-[a-z0-9-]+)?$/i.test(base)) return provider === 'chatgpt' ? 272_000 : 400_000
    if (/^gpt-5(?:-[a-z0-9-]+)?$/i.test(base)) return provider === 'chatgpt' ? 272_000 : 400_000
    if (/^gpt-4\.1(?:-[a-z0-9-]+)?$/i.test(base)) return 1_047_576
    if (/^gpt-4o(?:-[a-z0-9-]+)?$/i.test(base)) return 128_000
    if (/^o(?:3|4-mini)(?:-[a-z0-9-]+)?$/i.test(base)) return 200_000
  }
}

/** What a model uses until the user picks a strength. */
export function defaultEffort(levels: readonly Effort[], provider?: ProviderId, model = ''): Effort {
  if (provider === 'chatgpt' && levels.includes('medium') && !/^gpt-5\.[24](?:-|$)/.test(model)) return 'medium'
  return !levels.length || levels.includes('off') ? 'off' : 'medium'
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
