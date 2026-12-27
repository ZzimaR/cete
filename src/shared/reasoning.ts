import { official, type ProviderId } from './providers.ts'

/** Level names are the same in every language, as the providers and DSH write them. */
export const effortNames = {
  off: 'Off', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'XHigh', max: 'Max',
} as const
export type Effort = keyof typeof effortNames

/** Only expose distinct strengths known to work on the selected endpoint. */
export function supportedEfforts(provider: ProviderId, model: string): Effort[] {
  if (provider === official) return ['off', 'low', 'high', 'max']
  if (provider === 'openai' && /^gpt-5\.(2|4)(?:-\d{4}-\d{2}-\d{2})?$/.test(model)) {
    return ['off', 'low', 'medium', 'high', 'xhigh']
  }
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

/** What a model uses until the user picks a strength. */
export function defaultEffort(levels: readonly Effort[]): Effort {
  return !levels.length || levels.includes('off') ? 'off' : 'medium'
}

/** DSH may supply its own IDs and labels. Count only enabled levels, in catalog order. */
export function waveCount(level: string, levels: readonly string[]): number {
  const enabled = levels.filter(id => !['', 'default', 'auto', 'off', 'none', 'disabled'].includes(id.toLowerCase()))
  return Math.min(4, enabled.indexOf(level) + 1)
}
