import { ipcRenderer } from 'electron'
import { defaultTheme } from '@cete/workbench/themes'
import type { QuotaSource, QuotaWindow } from '@cete/contracts/desktop.ts'
import { limitAmount, limitLevel, tightestLimit } from '@cete/contracts/plan-limits.ts'
import type { TrayAppearance, TraySummary } from '../transport.ts'
import { dress, paint } from './tray-look.ts'

const el = (id: string) => document.getElementById(id)!
const number = (n: number) => n.toLocaleString('en-US')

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
  const en = document.documentElement.lang === 'en'
  const limit = tightestLimit(rows)
  const reset = limit?.resetAt && new Date(limit.resetAt)
  const when = reset && reset.toLocaleString(en ? 'en-US' : 'zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit',
    ...(reset.toDateString() !== new Date().toDateString() && { month: 'numeric', day: 'numeric' }) })
  row.dataset.level = limit && limitLevel(limit.remaining)
  row.querySelector('b')!.textContent = !limit ? '—' : en ? limitAmount(limit.remaining) + ' left' : '剩余 ' + limitAmount(limit.remaining)
  row.querySelector('b')!.title = when ? (en ? 'Resets ' : '重置时间 ') + when : ''
  row.querySelector('i')!.style.width = (limit?.remaining ?? 0) + '%'
}

function localizeStatic(en: boolean, hasData = false) {
  document.title = en ? 'Cete · Overview' : 'Cete · 概览'
  el('today').textContent = en ? 'Today’s usage' : '今日用量'
  el('running').textContent = en ? 'Running' : '运行中'
  el('jobs').textContent = en ? 'Active tasks' : '活跃任务'
  el('inbox').textContent = en ? 'Unread' : '未读收件'
  el('open').textContent = en ? 'Open Cete' : '打开 Cete'
  el('refresh').textContent = en ? 'Refresh' : '刷新'
  el('settings').textContent = en ? 'Settings' : '设置'
  if (!hasData) {
    if (el('time').textContent === '正在读取…' || el('time').textContent === 'Loading…') {
      el('time').textContent = en ? 'Loading…' : '正在读取…'
    }
    el('input').textContent = en ? 'In —' : '输入 —'
    el('output').textContent = en ? 'Out —' : '输出 —'
    el('cache').textContent = en ? 'Cache hit —' : '缓存 —'
  }
}

window.addEventListener('DOMContentLoaded', () => {
  paint(defaultTheme)
  for (const id of ['open', 'settings', 'refresh']) {
    el(id).addEventListener('click', () => ipcRenderer.send('tray:action', id))
  }
  window.addEventListener('keydown', e => { if (e.key === 'Escape') ipcRenderer.send('tray:action', 'hide') })
  ipcRenderer.on('tray:plans', (_event, appearance: TrayAppearance, sources: { source: QuotaSource; name: string }[]) => {
    dress(appearance)
    localizeStatic(appearance.language === 'en')
    el('plans').replaceChildren(...sources.map(plan))
    ipcRenderer.send('tray:size', document.documentElement.getBoundingClientRect().height)
  })
  ipcRenderer.on('tray:limits', (_event, source: QuotaSource, rows?: QuotaWindow[]) => limits(source, rows))
  ipcRenderer.on('tray:data', (_event, appearance: TrayAppearance, data?: TraySummary) => {
    const en = appearance.language === 'en'
    dress(appearance)
    localizeStatic(en, Boolean(data))
    if (!data) { el('time').textContent = en ? 'Unavailable' : '暂不可用'; return }
    const input = data.input + data.cached
    const total = input + data.output
    el('provider').textContent = data.provider
    el('time').textContent = new Date().toLocaleTimeString(en ? 'en-US' : 'zh-CN', { hour12: false })
    el('tokens').textContent = number(total)
    el('input').textContent = (en ? 'In ' : '输入 ') + number(input)
    el('output').textContent = (en ? 'Out ' : '输出 ') + number(data.output)
    el('cache').textContent = (en ? 'Cache hit ' : '缓存命中 ') + (input ? Math.round(data.cached / input * 100) + '%' : '—')
    el('read').style.width = (total ? input / total * 100 : 0) + '%'
    el('write').style.width = (total ? data.output / total * 100 : 0) + '%'
    for (const key of ['active', 'tasks', 'unread'] as const) el(key).textContent = number(data[key])
  })
})
