import { useEffect, useState, type CSSProperties } from 'react'
import type { QuotaSource, QuotaWindow } from '@cete/contracts/desktop.ts'
import { connectedPlans, currentLimit, limitAmount, limitLevel, planNames, tightestLimit } from '@cete/contracts/plan-limits.ts'
import { t } from '../../i18n/index.ts'
import { useWorkbenchPreferences } from '../../preferences/workbenchPreferences.ts'
import { useDesktopSettings } from '../settings/useDesktopSettings.ts'
import { antigravityOutline, logos } from './logos.ts'
import { formatTime, timeLeft } from '../../components/ui/time.ts'

export const readsPlans = navigator.userAgent.includes('Windows')

/** Map a model provider ID to its local subscription quota source, if any. */
export function planSourceOf(providerId: string): QuotaSource | undefined {
  if (providerId === 'chatgpt') return 'codex'
  if (providerId === 'antigravity') return 'antigravity'
  return undefined
}

/** The plans the user has connected. Their limits show up everywhere without another switch. */
export function usePlans() {
  const { antigravity } = useWorkbenchPreferences()
  const { settings } = useDesktopSettings()
  return connectedPlans({
    chatGPT: !!settings?.chatGPT?.active,
    antigravity: Boolean(settings?.antigravity?.connected || antigravity),
    windows: readsPlans,
  })
}

const planLogos: Record<QuotaSource, { light: string; dark?: string }> = { codex: logos.chatgpt!, antigravity: antigravityOutline }

function windowName(name: string) {
  if (name === '10080' || /^weekly\b/i.test(name)) return t("每周额度")
  if (name === 'primary') return t("主要限额")
  if (name === 'secondary') return t("次要限额")
  if (/^(5|five)[- ]hour/i.test(name)) return t("{count} 小时额度", { count: 5 })
  if (!/^\d+$/.test(name)) return name
  const minutes = Number(name)
  return minutes % 60 ? t("{count} 分钟额度", { count: minutes }) : t("{count} 小时额度", { count: minutes / 60 })
}

/** What is left, so the bar gets shorter as the plan is used. */
function Meter({ value }: { value: number }) {
  return <span aria-hidden="true" className="cete_quota_meter" data-level={limitLevel(value)}>
    <i style={{ width: value + '%' }} />
  </span>
}

/** Undefined while the first answer is on its way, null when the local client gives none. */
export function usePlanUsage(source: QuotaSource | undefined) {
  const [rows, setRows] = useState<QuotaWindow[] | null>()
  useEffect(() => {
    if (!source) {
      setRows(undefined)
      return
    }
    let active = true
    const refresh = async () => {
      if (document.hidden) return
      const value = await window.ceteDesktop.planUsage(source).catch(() => undefined)
      if (active) setRows(value?.length ? value : null)
    }
    void refresh()
    const timer = window.setInterval(refresh, 60_000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      active = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [source])
  return rows
}

/** Every limit with what is left of it and when it starts over. */
export function PlanLimits({ source, rows }: { source: QuotaSource; rows: ReturnType<typeof usePlanUsage> }) {
  if (!rows) return <p className="cete_quota_empty">{rows !== null ? t("查询中…")
    : source === 'codex' ? t("还没有读到余量。安装 Codex 应用并登录同一个账号后，这里会显示。") : t("没有读到余量。请确认本机客户端已安装并登录。")}</p>
  return <div className="cete_quota_groups">{Array.from(Map.groupBy(rows, row => row.group), ([name, list]) => <section key={name}>
    {name.toLowerCase() !== source && <h5>{name}</h5>}
    {list.map((row, index) => <div key={index} className="cete_quota_window">
      <span>{windowName(row.name)}</span>
      {currentLimit(row) ? <b>{t("剩余 {amount}", { amount: limitAmount(row.remaining) })}</b> : <b>—</b>}
      <Meter value={currentLimit(row) ? row.remaining : 0} />
      <small title={row.resetAt ? formatTime(row.resetAt) : undefined}>{!currentLimit(row) ? t("等待额度更新")
        : row.resetAt ? t("{time}后重置", { time: timeLeft(row.resetAt) }) : t("暂无重置时间")}</small>
    </div>)}
  </section>)}</div>
}

/** A glass with the logo of the plan. The water goes down as the plan is used, but the last of it stays visible. An empty outline means nobody knows. */
export function PlanGlass({ source, rows }: { source: QuotaSource; rows: ReturnType<typeof usePlanUsage> }) {
  const left = tightestLimit(rows)?.remaining
  const logo = planLogos[source]
  return <span className="cete_plan_glass" aria-hidden="true" data-level={left === undefined ? 'unknown' : limitLevel(left)}>
    {left !== undefined && <svg viewBox="0 0 28 28" style={{ '--left': .16 + .84 * left / 100 } as CSSProperties}>
      <path d="M-14 2q3.5-3 7 0t7 0 7 0 7 0 7 0 7 0 7 0 7 0V34H-14Z" />
      <path d="M-14 3q3.5 3 7 0t7 0 7 0 7 0 7 0 7 0 7 0 7 0V34H-14Z" />
    </svg>}
    <img src={logo.light} alt="" data-swap={logo.dark ? '' : undefined} />
    {logo.dark && <img src={logo.dark} alt="" data-dark="" />}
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
    <strong>{planNames[source]}</strong>
    <PlanLimits source={source} rows={rows} />
    {source === 'codex' && <p>{t("数据读取自本机 Codex 应用。")}</p>}
  </div>
}
