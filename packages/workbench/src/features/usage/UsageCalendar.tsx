import { useLayoutEffect, useRef } from 'react'
import type { UsageReport } from '@cete/contracts/usage.ts'
import { getLocale, t } from '../../i18n/index.ts'
import { formatTokenCount } from '../../i18n/format.ts'
import { levels } from './usageDays.ts'

export function UsageCalendar({ data, selected, choose }: {
  data: UsageReport
  selected: string
  choose: (date: string) => void
}) {
  const container = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    // Recent days stay in view when the page gets narrower.
    const el = container.current!
    const watch = new ResizeObserver(() => { el.scrollLeft = el.scrollWidth })
    watch.observe(el)
    return () => watch.disconnect()
  }, [data.today])
  const totals = new Map(data.calendar.map(d => [d.day, d.tokens]))
  const level = levels([...totals.values()])
  const name = (date: Date, options: Intl.DateTimeFormatOptions) => date.toLocaleDateString(getLocale(), { ...options, timeZone: 'UTC' })
  // Step through calendar dates independent of the length of a local day.
  const end = Date.parse(data.today)
  const dates = Array.from({ length: 365 }, (_, i) => new Date(end - (364-i)*86400000))
  const offset = (dates[0]!.getUTCDay() + 6) % 7
  return <section className="cete_usage_box">
    <header className="cete_usage_head">
      <strong>{t("Past year")}</strong>
      <span className="cete_year_legend" aria-hidden="true">{t("Less")}{[0, 1, 2, 3, 4].map(step => <i key={step} data-level={step} />)}{t("calendar::More")}</span>
    </header>
    <div className="cete_year_scroll" ref={container}>
      <div className="cete_year">
        {[0, 2, 4].map(row => <span key={row} aria-hidden style={{ gridColumn: 1, gridRow: row + 2 }}>{name(new Date(Date.UTC(2024, 0, 1 + row)), { weekday: 'narrow' })}</span>)}
        {dates.map((date, i) => {
          const day = date.toISOString().slice(0, 10)
          const n = totals.get(day) ?? 0
          const label = t("{date} · {usage}", {
            date: name(date, { year: 'numeric', month: 'long', day: 'numeric' }), usage: formatTokenCount(n),
          })
          const col = Math.floor((i + offset) / 7) + 2
          return <button type="button" key={day} title={label} aria-label={label}
            aria-pressed={selected === day} tabIndex={day === (selected || data.today) ? 0 : -1}
            data-level={level(n)} style={{ gridColumn: col, gridRow: (i + offset) % 7 + 2 }}
            onClick={() => choose(day === selected ? '' : day)}
            onKeyDown={e => {
              const delta = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 }[e.key]
              if (delta) {
                e.preventDefault()
                e.currentTarget.parentElement?.querySelectorAll('button')[i + delta]?.focus()
              }
            }} />
        })}
        {dates.map((date, i) => date.getUTCDate() === 1 && i < 350 &&
          <span key={i} aria-hidden style={{ gridColumn: Math.floor((i + offset) / 7) + 2, gridRow: 1 }}>{name(date, { month: 'short' })}</span>)}
      </div>
    </div>
    {data.legacyDates && <small>{t("Older entries retain UTC dates. New entries and budgets use local dates.")}</small>}
  </section>
}
