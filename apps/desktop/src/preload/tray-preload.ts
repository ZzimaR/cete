import { ipcRenderer } from 'electron'
import { defaultTheme } from '@cete/workbench/themes'
import { tFor } from '@cete/workbench/i18n'
import type { QuotaSource, QuotaWindow } from '@cete/contracts/desktop.ts'
import { limitAmount, limitLevel, tightestLimit } from '@cete/contracts/plan-limits.ts'
import type { TrayAppearance, TraySummary } from '../transport.ts'
import { dress, paint } from './tray-look.ts'

const el = (id: string) => document.getElementById(id)!

/** One line for each connected plan, with the limit that runs out first. */
function plan({ source, name: label }: { source: QuotaSource; name: string }) {
  const row = document.createElement('div')
  const [name, left, bar, fill] = ['span', 'b', 'div', 'i'].map(tag => document.createElement(tag))
  row.id = 'plan-' + source
  name!.textContent = label
  left!.textContent = '…'
  bar!.className = 'bar'
  bar!.append(fill!)
  row.append(name!, left!, bar!)
  return row
}

function limits(source: QuotaSource, rows?: QuotaWindow[]) {
  const row = document.getElementById('plan-' + source)
  if (!row) return
  const language = document.documentElement.lang === 'zh' ? 'zh' : 'en'
  const limit = tightestLimit(rows)
  const reset = limit?.resetAt ? new Date(limit.resetAt) : undefined
  const when = reset?.toLocaleString(language, { hourCycle: 'h23', hour: '2-digit', minute: '2-digit',
    ...(reset.toDateString() !== new Date().toDateString() && { month: 'numeric', day: 'numeric' }) })
  const level = limit && limitLevel(limit.remaining)
  if (level) row.dataset.level = level
  else delete row.dataset.level
  row.querySelector('b')!.textContent = limit ? tFor(language, "{amount} left", { amount: limitAmount(limit.remaining) }) : '—'
  row.querySelector('b')!.title = when ? tFor(language, "Resets at {time}", { time: when }) : ''
  row.querySelector('i')!.style.width = (limit?.remaining ?? 0) + '%'
}

type Summary = { status: 'loading' | 'unavailable' } | { status: 'ready'; value: TraySummary; updated: Date }

function render({ language }: TrayAppearance, summary: Summary) {
  const t = (key: string, params?: Record<string, string | number>) => tFor(language, key, params)
  const number = new Intl.NumberFormat(language)
  const data = summary.status === 'ready' ? summary.value : undefined
  const input = (data?.input ?? 0) + (data?.cached ?? 0)
  const output = data?.output ?? 0
  const total = input + output
  const cache = new Intl.NumberFormat(language, { style: 'percent' })
  const values = {
    provider: data?.provider ?? '',
    today: t("Today’s usage"),
    time: summary.status === 'ready' ? summary.updated.toLocaleTimeString(language, { hourCycle: 'h23' })
      : summary.status === 'loading' ? t("Loading…") : t("Unavailable"),
    tokens: data ? number.format(total) : '—',
    unit: t("tokens"),
    input: t("In {amount}", { amount: data ? number.format(input) : '—' }),
    output: t("Out {amount}", { amount: data ? number.format(output) : '—' }),
    cache: t("Cache hit {amount}", { amount: input && data ? cache.format(data.cached / input) : '—' }),
    running: t("Running"),
    jobs: t("Active tasks"),
    inbox: t("Unread"),
    open: t("Open Cete"),
    refresh: t("Refresh"),
    settings: t("Settings"),
  }
  document.title = t("Cete · Overview")
  for (const [id, text] of Object.entries(values)) el(id).textContent = text
  for (const key of ['active', 'tasks', 'unread'] as const) el(key).textContent = data ? number.format(data[key]) : '—'
  el('read').style.width = (total ? input / total * 100 : 0) + '%'
  el('write').style.width = (total ? output / total * 100 : 0) + '%'
}

window.addEventListener('DOMContentLoaded', () => {
  paint(defaultTheme)
  for (const id of ['open', 'settings', 'refresh']) {
    el(id).addEventListener('click', () => ipcRenderer.send('tray:action', id))
  }
  window.addEventListener('keydown', e => { if (e.key === 'Escape') ipcRenderer.send('tray:action', 'hide') })
  ipcRenderer.on('tray:plans', (_event, appearance: TrayAppearance, sources: { source: QuotaSource; name: string }[]) => {
    dress(appearance)
    render(appearance, { status: 'loading' })
    el('plans').replaceChildren(...sources.map(plan))
    ipcRenderer.send('tray:size', document.documentElement.getBoundingClientRect().height)
  })
  ipcRenderer.on('tray:limits', (_event, source: QuotaSource, rows?: QuotaWindow[]) => limits(source, rows))
  ipcRenderer.on('tray:data', (_event, appearance: TrayAppearance, data?: TraySummary) => {
    dress(appearance)
    render(appearance, data ? { status: 'ready', value: data, updated: new Date() } : { status: 'unavailable' })
  })
})
