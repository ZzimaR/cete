import type { Range, UsageReport } from '@cete/contracts/usage.ts'
import { getLocale, t } from '../../i18n/index.ts'
import { ceiling, daysOf } from './usageDays.ts'

export function UsageBars({ data, range, choose, describe }: {
  data: UsageReport; range: Range; choose: (day: string) => void; describe: (tokens: number, day: string) => string
}) {
  const tokens = new Map(data.calendar.map(item => [item.day, item.tokens]))
  const days = daysOf(range, data.today)
  const top = ceiling(Math.max(...days.map(day => tokens.get(day) ?? 0)))
  const short = new Intl.NumberFormat('en', { notation: 'compact' })
  const label = (day: string, options: Intl.DateTimeFormatOptions) => new Date(day).toLocaleDateString(getLocale(), { ...options, timeZone: 'UTC' })
  const models = Map.groupBy(data.trend, item => item.day)
  return <section className="cete_usage_box">
    <header className="cete_usage_head"><strong>{range === 'all' ? t("近 30 天") : t("每天的用量")}</strong></header>
    {/* The days below are reached with the keyboard in the calendar, which lists the same dates. */}
    <div className="cete_usage_chart">
      <span>{short.format(top)}</span><span>{short.format(top / 2)}</span><span>0</span>
      <div>{days.map((day, i) => {
        const n = tokens.get(day) ?? 0
        const tip = [label(day, { month: 'long', day: 'numeric', weekday: 'short' }), describe(n, day),
          ...(models.get(day) ?? []).sort((a, b) => b.tokens - a.tokens).slice(0, 4).map(item => item.model.split('/').at(-1) + '  ' + item.tokens.toLocaleString())].join('\n')
        const marked = range === 'week' || (range === 'month' ? i % 7 === 0 : (days.length - 1 - i) % 7 === 0)
        return <button type="button" key={day} tabIndex={-1} title={day > data.today ? undefined : tip} aria-label={day} disabled={!n} onClick={() => choose(day)}>
          <i>{n > 0 && <b style={{ height: Math.max(2, n / top * 100) + '%' }} />}</i>
          <small>{marked && label(day, range === 'week' ? { weekday: 'short' } : { month: 'numeric', day: 'numeric' })}</small>
        </button>
      })}</div>
    </div>
  </section>
}
