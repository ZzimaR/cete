import { official, type ProviderId } from './providers.ts'

export const effortNames = {
  off: '关闭推理', low: '低', medium: '中', high: '高', xhigh: '超高', max: '最高',
} as const
export type Effort = keyof typeof effortNames

/** Only expose distinct strengths known to work on the selected endpoint. */
export function supportedEfforts(provider: ProviderId, model: string): Effort[] {
  if (provider === official) return ['off', 'low', 'high', 'max']
  if (provider === 'openai' && /^gpt-5\.(2|4)(?:-\d{4}-\d{2}-\d{2})?$/.test(model)) {
    return ['off', 'low', 'medium', 'high', 'xhigh']
  }
  return []
}

/** DSH may supply its own IDs and labels. Count only enabled levels, in catalog order. */
export function waveCount(level: string, levels: readonly string[]): number {
  const enabled = levels.filter(id => !['', 'default', 'auto', 'off', 'none', 'disabled'].includes(id.toLowerCase()))
  return Math.min(4, enabled.indexOf(level) + 1)
}
