import { excerpt } from '../text.ts'
import type { ResolvedRoute } from '../model-routing.ts'

import { estimateTokens } from '@cete/contracts/token-estimate.ts'
export { estimateTokens }

const TRUNCATION_SUFFIX = '\n…(cut to fit the context budget)'

export function truncateToTokenBudget(text: string, maxTokens: number): string {
  if (!text || maxTokens <= 0) return ''
  if (estimateTokens(text) <= maxTokens) return text
  const suffixTokens = estimateTokens(TRUNCATION_SUFFIX)
  const contentBudget = maxTokens - suffixTokens
  if (contentBudget <= 0) return ''
  // Binary search a safe character prefix within remaining budget
  let lo = 0
  let hi = text.length
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (estimateTokens(text.slice(0, mid)) <= contentBudget) lo = mid
    else hi = mid - 1
  }
  return `${text.slice(0, lo).trimEnd()}${TRUNCATION_SUFFIX}`
}

// Reserve output space plus headroom for tools, framing and host instructions.
export function textBudget(route: ResolvedRoute): number | undefined {
  if (!route.contextWindow) return undefined
  return Math.max(0, Math.floor((route.contextWindow - (route.maxTokens ?? 0)) * 0.75))
}

/** Distribute space left by short entries across the longer ones. */
export function fitExcerpts(texts: string[], budget: number, unit: 'chars' | 'tokens'): string[] {
  const costs = texts.map(text => unit === 'chars' ? text.length : estimateTokens(text))
  if (costs.reduce((total, n) => total + n, 0) <= budget) return texts
  let remaining = Math.max(0, budget)
  const sorted = [...costs].sort((a, b) => a - b)
  for (const [i, cost] of sorted.entries()) {
    const share = Math.floor(remaining / (texts.length - i))
    if (cost > share) {
      // Bound both edges at the higher CJK rate. Leave a visible omission marker.
      const chars = unit === 'chars' ? share : Math.floor(share / 0.65)
      return texts.map((text, j) => costs[j]! > share ? excerpt(text, chars) : text)
    }
    remaining -= cost
  }
  return texts
}
