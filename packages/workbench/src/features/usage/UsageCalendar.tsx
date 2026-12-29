import { useLayoutEffect, useRef, useState } from 'react'
import type { UsageReport } from '@cete/contracts/usage.ts'
import { t } from '../../i18n/index.ts'

export function UsageCalendar({ data, selected, choose }: {
  data: UsageReport
  selected: string
  choose: (date: string) => void
}) {
  const [hover, setHover] = useState('')
  const container = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = container.current!
    el.scrollLeft = el.scrollWidth
  }, [data.today])
  const totals = new Map(data.calendar.map(d => [d.day, d.tokens]))
  const peak = Math.max(1, ...totals.values())
  const describe = (day: string) => day + ' · ' + (totals.get(day) ?? 0).toLocaleString() + ' tokens'
  // Step through calendar dates independent of the length of a local day.
  const end = Date.parse(data.today)
  const dates = Array.from({ length: 365 }, (_, i) => new Date(end - (364-i)*86400000))
  const offset = (dates[0]!.getUTCDay() + 6) % 7
  return <div className="cete_usage_box">
    <div className="cete_usage_box_head">
      <span className="cete_usage_section_title">{t("过去 365 天")}</span>
      <span className="cete_usage_day_readout">{describe(hover || selected || data.today)}</span>
    </div>
    <div className="cete_year_scroll" ref={container}>
      <div className="cete_year" onMouseLeave={() => setHover('')} onBlur={() => setHover('')}>
        {dates.map((date, i) => {
          const day = date.toISOString().slice(0, 10)
          const n = totals.get(day) ?? 0
          const label = describe(day)
          const col = Math.floor((i + offset) / 7) + 1
          return <button type="button" key={day} title={label} aria-label={label}
            aria-pressed={selected === day} tabIndex={day === (selected || data.today) ? 0 : -1}
            style={{ gridColumn: col, gridRow: (i + offset) % 7 + 2,
              background: n ? 'color-mix(in srgb, var(--cete-ok) ' + (25 + 75*Math.sqrt(n/peak)) + '%, var(--cete-surface))' : undefined }}
            onFocus={() => setHover(day)} onMouseEnter={() => setHover(day)} onClick={() => choose(day === selected ? '' : day)}
            onKeyDown={e => {
              const delta = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 }[e.key]
              if (delta) {
                e.preventDefault()
                e.currentTarget.parentElement?.querySelectorAll('button')[i + delta]?.focus()
              }
            }} />
        })}
        {dates.map((date, i) => date.getUTCDate() === 1 && i < 350 &&
          <span key={i} aria-hidden style={{ gridColumn: Math.floor((i+offset)/7)+1, gridRow: 1 }}>
            {date.toISOString().slice(5,7)}
          </span>)}
      </div>
    </div>
    {data.legacyDates && <small>{t("旧记录保留 UTC 日期，新记录和预算使用本地日期。")}</small>}
  </div>
}
