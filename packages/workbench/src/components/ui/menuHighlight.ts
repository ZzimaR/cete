import type { SyntheticEvent } from 'react'

// Use the real row bounds so wrapped text, separators and scroll don't shift the highlight.
function followRow(event: SyntheticEvent<HTMLElement>) {
  const menu = event.currentTarget
  const row = (event.target as Element).closest<HTMLElement>('.cete_menu_row:enabled')
  // Rows inside a list of their own scroll apart from the menu, so they keep a plain highlight.
  if (!row || row.offsetParent !== menu || row.closest('.cete_model_list')) return
  menu.style.setProperty('--row-top', row.offsetTop + 'px')
  menu.style.setProperty('--row-height', row.offsetHeight + 'px')
}

export const menuHighlight = { onPointerOver: followRow, onFocus: followRow }
