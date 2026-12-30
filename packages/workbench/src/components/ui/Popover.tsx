import { useLayoutEffect, useRef, useState, type ReactNode, type SyntheticEvent } from 'react'

/** Closes an open popover from anywhere, for example after a choice. */
export const closePopover = (id: string) => document.getElementById(id)?.hidePopover()

/** The button that opens it, or the group of buttons that button belongs to. */
function anchorOf(id: string) {
  const button = document.querySelector(`[popovertarget="${CSS.escape(id)}"]`)
  return button?.closest('[data-popover-anchor]') ?? button
}

const rows = (panel: HTMLElement) =>
  Array.from(panel.querySelectorAll('button')).filter(item => !item.disabled && item.offsetParent)

// Use the real row bounds so wrapped text, separators and scroll don't shift the highlight.
function followRow(event: SyntheticEvent<HTMLElement>) {
  const menu = event.currentTarget
  const row = (event.target as Element).closest<HTMLElement>('.cete_menu_row:enabled')
  // Rows inside a list of their own scroll apart from the menu, so they keep a plain highlight.
  if (!row || row.offsetParent !== menu || row.closest('.cete_model_list')) return
  menu.style.setProperty('--row-top', row.offsetTop + 'px')
  menu.style.setProperty('--row-height', row.offsetHeight + 'px')
}

/**
 * The one way to open a panel next to a button. Give the button `popoverTarget={id}`.
 * The browser keeps the panel above everything else, closes it on Escape or a click outside,
 * and returns the focus to the button.
 */
export function Popover({ point, id, label, role = 'dialog', className = '', side = 'below', align = 'start', fit, onChange, onClick, onKeyDown, children }: {
  point?: { x: number; y: number; anchor: HTMLElement }
  id: string
  label: string
  role?: 'dialog' | 'menu' | 'listbox'
  className?: string
  /** Where it opens when there is room. */
  side?: 'above' | 'below'
  align?: 'start' | 'end'
  /** At least as wide as the button. */
  fit?: boolean
  onChange?: (open: boolean) => void
  onClick?: React.MouseEventHandler<HTMLDivElement>
  onKeyDown?: React.KeyboardEventHandler<HTMLDivElement>
  /** A function renders only while the panel is open. */
  children: ReactNode | (() => ReactNode)
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  useLayoutEffect(() => {
    const panel = ref.current!
    const anchor = point?.anchor ?? anchorOf(id)
    if (!open || !anchor) return
    const place = () => {
      const at = point ? new DOMRect(point.x, point.y) : anchor.getBoundingClientRect()
      if (fit) panel.style.minWidth = at.width + 'px'
      const { offsetWidth: width, offsetHeight: height } = panel
      const below = at.bottom + 6, above = at.top - height - 6
      const under = side === 'below' ? below + height + 8 <= innerHeight || above < 8 : above < 8 && below + height + 8 <= innerHeight
      const left = align === 'start' ? at.left : at.right - width
      panel.style.left = Math.max(8, Math.min(left, innerWidth - width - 8)) + 'px'
      panel.style.top = Math.max(8, Math.min(under ? below : above, innerHeight - height - 8)) + 'px'
    }
    place()
    const current = panel.querySelector<HTMLElement>('[data-scroll-target]') ??
      panel.querySelector<HTMLElement>('[aria-pressed=true], [aria-checked=true], [aria-selected=true]')
    current?.scrollIntoView({ block: 'nearest' })
    ;(panel.querySelector<HTMLElement>('input[type=range], input[type=search]') ?? current ?? rows(panel)[0])?.focus({ preventScroll: true })
    const observer = new ResizeObserver(place)
    observer.observe(panel)
    observer.observe(anchor)
    // The page behind can still scroll.
    const scrolled = (event: Event) => { if (!panel.contains(event.target as Node)) place() }
    window.addEventListener('scroll', scrolled, true)
    window.addEventListener('resize', place)
    return () => {
      observer.disconnect()
      window.removeEventListener('scroll', scrolled, true)
      window.removeEventListener('resize', place)
    }
  }, [open, point])
  useLayoutEffect(() => {
    if (point) ref.current?.showPopover()
  }, [point])
  return <div ref={ref} id={id} popover="auto" role={role} aria-label={label} className={'cete_popover ' + className}
    data-ready={open} onPointerOver={followRow} onFocus={followRow} onClick={onClick}
    onToggle={event => {
      if (event.target !== event.currentTarget) return
      const shown = event.currentTarget.matches(':popover-open')
      setOpen(shown)
      onChange?.(shown)
    }}
    onKeyDown={event => {
      onKeyDown?.(event)
      if (event.key === 'Escape') return event.stopPropagation()
      const field = event.target as HTMLElement
      const searching = field.matches('input[type=search]')
      if (event.defaultPrevented || event.nativeEvent.isComposing || (field.matches('input, textarea, select') && !searching)) return
      const items = rows(event.currentTarget), at = items.indexOf(field as HTMLButtonElement)
      const next = { ArrowDown: at + 1, ArrowUp: at < 0 ? -1 : at - 1, ...(!searching && { Home: 0, End: -1 }) }[event.key]
      if (next === undefined) return
      event.preventDefault()
      items[(next + items.length) % items.length]?.focus()
    }}>
    {typeof children === 'function' ? open && children() : children}
  </div>
}
