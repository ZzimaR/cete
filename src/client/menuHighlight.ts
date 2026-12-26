import type { SyntheticEvent } from 'react'

// Use the real row bounds so wrapped text, separators and scroll don't shift the highlight.
function followRow(event: SyntheticEvent<HTMLElement>) {
  const menu = event.currentTarget
  const row = (event.target as Element).closest('button:enabled')
  if (!(row instanceof HTMLElement) || row.parentElement !== menu) return
  menu.style.setProperty('--row-top', row.offsetTop + 'px')
  menu.style.setProperty('--row-height', row.offsetHeight + 'px')
}

export const menuHighlight = { onPointerOver: followRow, onFocus: followRow }
