import { useEffect, useId, useState } from 'react'
import type { QuotaSource, QuotaWindow } from '@cete/contracts/desktop.ts'
import { t } from '../../i18n/index.ts'
import { useWorkbenchPreferences } from '../../preferences/workbenchPreferences.ts'
import { formatTime } from '../../components/ui/time.ts'

function windowName(name: string) {
  if (name === '10080' || /^weekly\b/i.test(name)) return t("周限额")
  if (name === 'primary') return t("主要限额")
  if (name === 'secondary') return t("次要限额")
  if (/^(5|five)[- ]hour/i.test(name)) return t("{count} 小时", { count: 5 })
  if (!/^\d+$/.test(name)) return name
  const minutes = Number(name)
  return minutes % 60 ? t("{count} 分钟", { count: minutes }) : t("{count} 小时", { count: minutes / 60 })
}

function amount(value: number) {
  return value > 0 && value < 1 ? '<1%' : Math.floor(value + 1e-8) + '%'
}

function Meter({ value }: { value: number }) {
  return <span aria-hidden="true" className="cete_quota_meter" data-low={value <= 15}>
    <i style={{ width: value + '%' }} />
  </span>
}

function Limits({ source, expanded }: { source: QuotaSource; expanded: boolean }) {
  const [rows, setRows] = useState<QuotaWindow[] | null>()
  const [open, setOpen] = useState(false)
  const id = useId()
  useEffect(() => {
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
  const codex = source === 'codex'
  const title = codex ? t("本机 Codex") : t("本机 Antigravity")
  const valid = rows?.filter(row => !row.resetAt || row.resetAt > Date.now())
  const lowest = valid?.length ? Math.min(...valid.map(row => row.remaining)) : undefined
  const summary = lowest === undefined ? rows === undefined ? '…' : '—' : amount(lowest)
  const detail = rows === null ? t("无法获取余量，请检查本机客户端是否已安装并登录。") : t("查询中…")
  return <div className="cete_quota" onMouseLeave={() => setOpen(false)}>
    {!expanded && <button type="button" aria-expanded={open} aria-controls={id}
      aria-label={title + ' · ' + t("最低剩余 {amount}", { amount: summary })}
      onMouseEnter={() => setOpen(true)} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}
      onClick={() => setOpen(true)} onKeyDown={event => {
        if (event.key === 'Escape' && open) { event.preventDefault(); event.stopPropagation(); setOpen(false) }
      }}>
      {codex ? 'Codex' : 'Antigravity'}
      {lowest !== undefined && <Meter value={lowest} />}<b>{summary}</b>
    </button>}
    <div id={id} className="cete_quota_detail" hidden={!expanded && !open}>
      <strong>{title}</strong>
      {rows ? Array.from(Map.groupBy(rows, row => row.group), ([name, list]) => <div key={name}>
        {name.toLowerCase() !== source && <b>{name}</b>}
        {list.map((row, index) => {
          const expired = !!row.resetAt && row.resetAt <= Date.now()
          return <div key={index} className="cete_quota_window">
            <span>{windowName(row.name)}</span>
            {!expired && <><Meter value={row.remaining} /><b>{amount(row.remaining)}</b></>}
            <span>{expired ? t("等待额度更新") : row.resetAt && t("{time} 重置", { time: formatTime(row.resetAt) })}</span>
          </div>
        })}
      </div>) : <p>{detail}</p>}
      {codex && !expanded && <p>{t("本机 Codex 的额度可能与 Cete 中的 ChatGPT 不同。")}</p>}
    </div>
  </div>
}

export function PlanUsage({ expanded = false }: { expanded?: boolean }) {
  const { codexUsage, antigravityUsage } = useWorkbenchPreferences()
  if (!codexUsage && !antigravityUsage) return null
  return <div className="cete_plan_usage" data-expanded={expanded} role="region" aria-label={t("套餐余量")}>
    {codexUsage && <Limits source="codex" expanded={expanded} />}
    {antigravityUsage && <Limits source="antigravity" expanded={expanded} />}
  </div>
}
