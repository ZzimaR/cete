import type { QuotaSource, QuotaWindow } from './desktop.ts'

/** The account behind the numbers. The local Codex app reads the plan of a ChatGPT account. */
export const planNames: Record<QuotaSource, string> = { codex: 'ChatGPT', antigravity: 'Antigravity' }

/** The plans whose limits can be shown. Reading a local client is written for Windows only. */
export function connectedPlans({ chatGPT, antigravity, windows }: { chatGPT: boolean; antigravity: boolean; windows: boolean }): QuotaSource[] {
  return windows ? [...(chatGPT ? ['codex'] as const : []), ...(antigravity ? ['antigravity'] as const : [])] : []
}

/** False once the limit has started over and the number is out of date. */
export const currentLimit = (row: QuotaWindow) => !row.resetAt || row.resetAt > Date.now()

/** The tightest limit decides how much of a plan can still be used. */
export function tightestLimit(rows: QuotaWindow[] | null | undefined) {
  return rows?.filter(currentLimit).reduce<QuotaWindow | undefined>((low, row) => low && low.remaining <= row.remaining ? low : row, undefined)
}

export const limitLevel = (left: number) => left <= 10 ? 'out' : left <= 30 ? 'low' : undefined

export function limitAmount(left: number) {
  return left > 0 && left < 1 ? '<1%' : Math.floor(left + 1e-8) + '%'
}
