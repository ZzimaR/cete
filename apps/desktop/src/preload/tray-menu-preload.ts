import { ipcRenderer } from 'electron'
import type { TrayAppearance, TrayMenuItem } from '../transport.ts'
import { dress } from './tray-look.ts'

const svg = (id: string) => {
  const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use')
  icon.setAttribute('viewBox', '0 0 24 24')
  icon.setAttribute('aria-hidden', 'true')
  use.setAttribute('href', '#' + id)
  icon.append(use)
  return icon
}

function row({ id, label, type, checked }: TrayMenuItem) {
  if (type === 'separator') return document.createElement('hr')
  const button = document.createElement('button')
  const text = document.createElement('span')
  text.textContent = label
  button.dataset.id = id
  button.role = type === 'checkbox' ? 'menuitemcheckbox' : 'menuitem'
  button.append(svg(id), text)
  if (type === 'checkbox') {
    button.ariaChecked = String(checked)
    if (checked) button.append(svg('check'))
  }
  button.addEventListener('click', () => ipcRenderer.send('tray:menu-choose', id))
  return button
}

window.addEventListener('DOMContentLoaded', () => {
  const menu = document.querySelector('menu')!
  const rows = () => [...menu.querySelectorAll('button')]
  ipcRenderer.on('tray:menu', (_event, appearance: TrayAppearance, items: TrayMenuItem[]) => {
    dress(appearance)
    menu.replaceChildren(...items.map(row))
    menu.focus()
    ipcRenderer.send('tray:size', menu.getBoundingClientRect().height)
  })
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape') return ipcRenderer.send('tray:menu-choose')
    const list = rows()
    const at = list.indexOf(document.activeElement as HTMLButtonElement)
    const next = { ArrowDown: at + 1, ArrowUp: at < 0 ? -1 : at - 1, Home: 0, End: -1 }[event.key]
    if (next === undefined) return
    event.preventDefault()
    list.at(next % list.length)?.focus()
  })
  // The pointer and the arrow keys move the same highlight.
  menu.addEventListener('pointermove', event => {
    const button = (event.target as Element).closest('button')
    if (button) button.focus({ focusVisible: false } as FocusOptions)
    else menu.focus()
  })
  menu.addEventListener('pointerleave', () => menu.focus())
})
