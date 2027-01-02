import type { Range, UsageReport } from '@cete/contracts/usage.ts'
import { getLocale, t } from '../../i18n/index.ts'
import { compactNumber, formatNumber } from '../../i18n/format.ts'
import { ceiling, daysOf } from './usageDays.ts'

export function UsageBars({ data, range, choose, describe }: {
  data: UsageReport; range: Range; choose: (day: string) => void; describe: (tokens: number, day: string) => string
}) {
  const tokens = new Map(data.calendar.map(item => [item.day, item.tokens]))
  const days = daysOf(range, data.today)
  const top = ceiling(Math.max(...days.map(day => tokens.get(day) ?? 0)))
  const label = (day: string, options: Intl.DateTimeFormatOptions) => new Date(day).toLocaleDateString(getLocale(), { ...options, timeZone: 'UTC' })
  const models = Map.groupBy(data.trend, item => item.day)
  /** One part of a bar for each model with a color. The others share the last one. */
  const parts = (day: string) => {
    const sums = [...data.topModels.map(() => 0), 0]
    for (const { model, tokens } of models.get(day) ?? []) {
      const at = data.topModels.indexOf(model)
      sums[at < 0 ? data.topModels.length : at]! += tokens
    }
    return sums
  }
  const used = [...data.topModels, ''].filter((_, at) => days.some(day => parts(day)[at]! > 0))
  const series = (model: string) => model ? data.topModels.indexOf(model) + 1 : 'other'
  return <section className="cete_usage_box">
    <header className="cete_usage_head"><strong>{range === 'all' ? t("Last 30 days") : t("Daily use")}</strong>
      {used.length > 1 && <span className="cete_usage_legend">{used.map(model => <span key={model} title={model || undefined}>
        <i data-series={series(model)} />{model.split('/').at(-1) || t("Other")}</span>)}</span>}
    </header>
    {/* The days below are reached with the keyboard in the calendar, which lists the same dates. */}
    <div className="cete_usage_chart">
      <span>{compactNumber(top)}</span><span>{compactNumber(top / 2)}</span><span>{formatNumber(0)}</span>
      <div>{days.map((day, i) => {
        const n = tokens.get(day) ?? 0
        const dayLabel = label(day, { month: 'long', day: 'numeric', weekday: 'short' })
        const tip = [dayLabel, describe(n, day),
          ...(models.get(day) ?? []).sort((a, b) => b.tokens - a.tokens).slice(0, 4).map(item => item.model.split('/').at(-1) + '  ' + formatNumber(item.tokens))].join('\n')
        const marked = range === 'week' || (range === 'month' ? i % 7 === 0 : (days.length - 1 - i) % 7 === 0)
        return <button type="button" key={day} tabIndex={-1} title={day > data.today ? undefined : tip} aria-label={dayLabel} disabled={!n} onClick={() => choose(day)}>
          <i>{n > 0 && <span style={{ height: Math.max(2, n / top * 100) + '%' }}>{parts(day).map((tokens, at) => tokens > 0 &&
            <b key={at} data-series={series(data.topModels[at] ?? '')} style={{ flexGrow: tokens }} />)}</span>}</i>
          <small>{marked && label(day, range === 'week' ? { weekday: 'short' } : { month: 'numeric', day: 'numeric' })}</small>
        </button>
      })}</div>
    </div>
  </section>
}
