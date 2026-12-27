import { ipcRenderer } from 'electron'
import type { DesktopAppearance } from '../../../src/shared/desktop.ts'
import type { TraySummary } from './transport.ts'

const el = (id: string) => document.getElementById(id)!
const number = (n: number) => n.toLocaleString('en-US')

window.addEventListener('DOMContentLoaded', () => {
  for (const id of ['open', 'settings', 'refresh']) {
    el(id).addEventListener('click', () => ipcRenderer.send('tray:action', id))
  }
  window.addEventListener('keydown', e => { if (e.key === 'Escape') ipcRenderer.send('tray:action', 'hide') })
  ipcRenderer.on('tray:data', (_event, appearance: DesktopAppearance, data?: TraySummary) => {
    const en = appearance.language === 'en'
    document.documentElement.lang = appearance.language
    document.documentElement.style.colorScheme = appearance.theme === 'system' ? 'light dark' : appearance.theme
    document.documentElement.dataset.palette = appearance.palette
    document.title = en ? 'Cete · Overview' : 'Cete · 概览'
    el('today').textContent = en ? 'Today’s usage · UTC' : '今日用量 · UTC'
    el('running').textContent = en ? 'Running' : '运行中'
    el('jobs').textContent = en ? 'Active tasks' : '活跃任务'
    el('inbox').textContent = en ? 'Unread' : '未读收件'
    el('open').textContent = en ? 'Open Cete ↗' : '打开 Cete ↗'
    el('refresh').textContent = en ? 'Refresh' : '刷新'
    el('settings').textContent = en ? 'Settings' : '设置'
    if (!data) { el('time').textContent = en ? 'Unavailable' : '暂不可用'; return }
    const input = data.input + data.cached
    const total = input + data.output
    el('provider').textContent = data.provider
    el('time').textContent = new Date().toLocaleTimeString('zh-CN', { hour12: false })
    el('tokens').textContent = number(total)
    el('input').textContent = (en ? 'In ' : '输入 ') + number(input)
    el('output').textContent = (en ? 'Out ' : '输出 ') + number(data.output)
    el('cache').textContent = (en ? 'Cache hit ' : '缓存命中 ') + (input ? Math.round(data.cached / input * 100) + '%' : '—')
    el('read').style.width = (total ? input / total * 100 : 0) + '%'
    el('write').style.width = (total ? data.output / total * 100 : 0) + '%'
    for (const key of ['active', 'tasks', 'unread'] as const) el(key).textContent = number(data[key])
  })
})
