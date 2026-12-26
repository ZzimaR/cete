import { ipcRenderer } from 'electron'
import type { TraySummary } from './transport.ts'

const el = (id: string) => document.getElementById(id)!
const number = (n: number) => n.toLocaleString('en-US')

window.addEventListener('DOMContentLoaded', () => {
  for (const id of ['open', 'settings', 'refresh']) {
    el(id).addEventListener('click', () => ipcRenderer.send('tray:action', id))
  }
  window.addEventListener('keydown', e => { if (e.key === 'Escape') ipcRenderer.send('tray:action', 'hide') })
  ipcRenderer.on('tray:data', (_event, data?: TraySummary) => {
    if (!data) { el('time').textContent = '暂不可用'; return }
    const input = data.input + data.cached
    const total = input + data.output
    el('provider').textContent = data.provider
    el('time').textContent = new Date().toLocaleTimeString('zh-CN', { hour12: false })
    el('tokens').textContent = number(total)
    el('input').textContent = '输入 ' + number(input)
    el('output').textContent = '输出 ' + number(data.output)
    el('cache').textContent = '缓存命中 ' + (input ? Math.round(data.cached / input * 100) + '%' : '—')
    el('read').style.width = (total ? input / total * 100 : 0) + '%'
    el('write').style.width = (total ? data.output / total * 100 : 0) + '%'
    for (const key of ['active', 'tasks', 'unread'] as const) el(key).textContent = number(data[key])
  })
})
