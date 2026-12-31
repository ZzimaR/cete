import type { PlanStates, QuotaSource, QuotaWindow } from './desktop.ts'
import { activePlans } from './plans.ts'

export function connectedPlans(states: PlanStates | undefined, windows: boolean): QuotaSource[] {
  return windows ? activePlans(states).map(plan => plan.quotaSource) : []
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
