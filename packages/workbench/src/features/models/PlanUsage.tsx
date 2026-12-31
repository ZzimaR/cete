import { useEffect, useState, type CSSProperties } from 'react'
import type { QuotaSource, QuotaWindow } from '@cete/contracts/desktop.ts'
import { connectedPlans, currentLimit, limitAmount, limitLevel, tightestLimit } from '@cete/contracts/plan-limits.ts'
import { t } from '../../i18n/index.ts'
import { useDesktopSettings } from '../settings/useDesktopSettings.ts'
import { planFor, quotaPlan } from '@cete/contracts/plans.ts'
import { planText } from './planText.ts'
import { ProviderMark } from './ProviderMark.tsx'
import { formatTime, timeLeft } from '../../components/ui/time.ts'

export const readsPlans = navigator.userAgent.includes('Windows')
export const planSourceOf = (id: string) => planFor(id)?.quotaSource

export function usePlans() {
  const { settings } = useDesktopSettings()
  return connectedPlans(settings?.planStates, readsPlans)
}

export function windowName(name: string) {
  if (name === '10080' || /^weekly\b/i.test(name)) return t("Weekly limit")
  if (name === 'primary') return t("quota::Primary")
  if (name === 'secondary') return t("Secondary")
  if (/^(5|five)[- ]hour/i.test(name)) return t("{count}-hour limit", { count: 5 })
  if (!/^\d+$/.test(name)) return name
  const minutes = Number(name)
  return minutes % 60 ? t("{count}-minute limit", { count: minutes }) : t("{count}-hour limit", { count: minutes / 60 })
}

/** What is left, so the bar gets shorter as the plan is used. */
function Meter({ value }: { value: number }) {
  return <span aria-hidden="true" className="cete_quota_meter" data-level={limitLevel(value)}>
    <i style={{ width: value + '%' }} />
  </span>
}

/** Undefined while the first answer is on its way, null when the local client gives none. */
export function usePlanRows(sources: string[]) {
  const key = sources.join(',')
  const [rows, setRows] = useState<Record<string, QuotaWindow[] | null>>({})
  useEffect(() => {
    let active = true
    setRows({})
    if (!key) return
    const refresh = () => {
      if (document.hidden) return
      for (const source of key.split(',')) {
        void window.ceteDesktop.planUsage(source).catch(() => undefined).then(value => {
          if (active) setRows(previous => ({ ...previous, [source]: value?.length ? value : null }))
        })
      }
    }
    refresh()
    const timer = window.setInterval(refresh, 60_000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      active = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [key])
  return (source: string) => rows[source]
}

export function usePlanUsage(source: QuotaSource) {
  return usePlanRows([source])(source)
}

/** Every limit with what is left of it and when it starts over. */
export function PlanLimits({ source, rows }: { source: QuotaSource; rows: ReturnType<typeof usePlanUsage> }) {
  if (!rows) return <p className="cete_quota_empty">{rows !== null ? t("quota::Checking…")
    : planText(quotaPlan(source), 'empty') || t("No limits were found. Check that the local app is installed and signed in.")}</p>
  return <div className="cete_quota_groups">{Array.from(Map.groupBy(rows, row => row.group), ([name, list]) => <section key={name}>
    {name.toLowerCase() !== source && <h5>{name}</h5>}
    {list.map((row, index) => <div key={index} className="cete_quota_window">
      <span>{windowName(row.name)}</span>
      {currentLimit(row) ? <b>{t("{amount} left", { amount: limitAmount(row.remaining) })}</b> : <b>—</b>}
      <Meter value={currentLimit(row) ? row.remaining : 0} />
      <small title={row.resetAt ? formatTime(row.resetAt) : undefined}>{!currentLimit(row) ? t("Awaiting quota update")
        : row.resetAt ? t("Resets in {time}", { time: timeLeft(row.resetAt) }) : t("No reset time")}</small>
    </div>)}
  </section>)}</div>
}

// A plugin supplies the artwork and motion. Render it as an isolated image, never as DOM or CSS.
export function badgeImage(image: string, remaining: number) {
  const percent = String(Math.min(100, Math.max(0, Number.isFinite(remaining) ? remaining : 0)))
  return 'url("data:image/svg+xml;charset=utf-8,' + encodeURIComponent(image.replaceAll('{{percent}}', percent)) + '")'
}

export function PlanBadge({ source, rows }: { source: QuotaSource; rows: ReturnType<typeof usePlanUsage> }) {
  const left = tightestLimit(rows)?.remaining
  const plan = quotaPlan(source)
  if (!plan?.badge) return <ProviderMark id={plan?.id} name={plan?.name ?? source} />
  const badge = plan.badge
  const logo = badge.logo ?? plan.logo
  return <span className="cete_plan_badge" aria-hidden="true" data-level={left === undefined ? 'unknown' : limitLevel(left)}>
    {left !== undefined && <i style={{
      '--badge-image': badgeImage(badge.image, left),
      '--badge-still': badgeImage(badge.staticImage, left),
    } as CSSProperties} />}
    {logo && <img src={logo.light} alt="" data-swap={logo.dark ? '' : undefined} />}
    {logo?.dark && <img src={logo.dark} alt="" data-dark="" />}
  </span>
}

/** Hover detail panel showing every quota window for a plan provider. */
export function PlanDetailPanel({ source, rows, side = 'right', onEnter, onLeave }: {
  source: QuotaSource
  rows: ReturnType<typeof usePlanUsage>
  side?: 'right' | 'left' | 'inline'
  onEnter: () => void
  onLeave: () => void
}) {
  return <div className="cete_plan_detail" data-side={side} onMouseEnter={onEnter} onMouseLeave={onLeave}>
    <strong>{quotaPlan(source)?.name}</strong>
    <PlanLimits source={source} rows={rows} />
    {planText(quotaPlan(source), 'source') && <p>{planText(quotaPlan(source), 'source')}</p>}
  </div>
}
