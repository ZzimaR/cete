export type Range = 'today' | 'week' | 'month' | 'all'
export type Budget = { scope: string; period: 'day' | 'month' | 'task'; limit: number; block: boolean }
export type Price = { model: string; input: number; cached: number; output: number }
export type UsageChange = { budget: Budget } | { price: Price } | { removePrice: string }
export type Totals = { input: number; cached: number; output: number; cost: number; saved: number; calls: number; unknown: number; missing: number }
export type Breakdown = Totals & { label: string }
export type UsageReport = {
  totals: Totals
  groups: Record<'day' | 'model' | 'bot' | 'room' | 'task' | 'chain' | 'kind' | 'session', Breakdown[]>
  today: string
  firstSessionDay?: string
  legacyDates: boolean
  calendar: { day: string; tokens: number }[]
  trend: { day: string; model: string; tokens: number }[]
  /** The most used models of the past year. A model keeps its place, and so its color, in every period. */
  topModels: string[]
  prices: Price[]
  budgets: (Budget & { spent: number })[]
}
