/**
 * Lightweight token estimation and budget helpers.
 * Approximates CJK characters at ~0.65 tokens/char and ASCII/Latin words at ~0.28 tokens/char.
 */
export function estimateTokens(text: string): number {
  if (!text) return 0
  let cjk = 0
  let other = 0
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (
      (code >= 0x4e00 && code <= 0x9fff)
      || (code >= 0x3400 && code <= 0x4dbf)
      || (code >= 0x3000 && code <= 0x303f)
      || (code >= 0xff00 && code <= 0xffef)
    ) {
      cjk++
    } else {
      other++
    }
  }
  return Math.ceil(cjk * 0.65 + other * 0.28)
}

const TRUNCATION_SUFFIX = '\n…(已按上下文预算截断)'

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
