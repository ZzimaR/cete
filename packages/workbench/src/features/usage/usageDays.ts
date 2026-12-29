import type { Range } from '@cete/contracts/usage.ts'

const DAY = 86_400_000
const key = (ms: number) => new Date(ms).toISOString().slice(0, 10)

/** Every calendar day of the period, also those without calls, so that equal widths mean equal time. */
export function daysOf(range: Range, today: string) {
  const end = Date.parse(today), date = new Date(end)
  if (range === 'week') return Array.from({ length: 7 }, (_, i) => key(end + (i - (date.getUTCDay() + 6) % 7) * DAY))
  if (range === 'month') {
    const [year, month] = [date.getUTCFullYear(), date.getUTCMonth()]
    return Array.from({ length: new Date(Date.UTC(year, month + 1, 0)).getUTCDate() }, (_, i) => key(Date.UTC(year, month, i + 1)))
  }
  return Array.from({ length: 30 }, (_, i) => key(end - (29 - i) * DAY))
}

/** The next round number, so that the line on top of the chart has a short label. */
export function ceiling(n: number) {
  const unit = 10 ** Math.floor(Math.log10(Math.max(1, n)))
  return [1, 1.5, 2, 3, 4, 5, 6, 8, 10].map(step => step * unit).find(top => top >= n)!
}

/** Four steps with as many busy days in each, so one very busy day does not make the others look empty. */
export function levels(values: number[]) {
  const sorted = values.filter(n => n > 0).sort((a, b) => a - b)
  const steps = [.25, .5, .75].map(part => sorted[Math.floor(sorted.length * part)] ?? 0)
  return (n: number) => n > 0 ? 1 + steps.filter(step => n > step).length : 0
}
