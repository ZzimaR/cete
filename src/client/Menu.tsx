import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Icon } from './icons.tsx'

const choices = (menu: HTMLElement) =>
  Array.from(menu.querySelectorAll('button')).filter(item => !item.disabled && item.offsetParent)

/** A button that opens a menu in the top layer, so scrolling panels never clip it. */
export function MenuButton({ label, text, icon = 'more', className = 'cete_icon_btn', filtered, children }: {
  label: string
  text?: string
  icon?: React.ComponentProps<typeof Icon>['name']
  className?: string
  filtered?: boolean
  children: () => ReactNode
}) {
  const id = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  useLayoutEffect(() => {
    if (!open) return
    const menu = panel.current!
    const place = () => {
      const rect = trigger.current!.getBoundingClientRect()
      const below = rect.bottom + 5
      const fits = below + menu.offsetHeight + 8 <= innerHeight
      menu.style.left = Math.max(8, Math.min(rect.right - menu.offsetWidth, innerWidth - menu.offsetWidth - 8)) + 'px'
      menu.style.top = Math.max(8, fits ? below : rect.top - menu.offsetHeight - 5) + 'px'
    }
    place()
    const items = choices(menu)
    ;(items.find(item => item.ariaChecked === 'true') ?? items[0])?.focus({ preventScroll: true })
    // The list behind the menu can still scroll.
    window.addEventListener('scroll', place, true)
    window.addEventListener('resize', place)
    return () => {
      window.removeEventListener('scroll', place, true)
      window.removeEventListener('resize', place)
    }
  }, [open])
  return <>
    <button type="button" ref={trigger} className={className} popoverTarget={id} title={text ? undefined : label} aria-label={text ? undefined : label}
      aria-haspopup="menu" aria-expanded={open} data-filtered={filtered || undefined}>
      <Icon name={icon} size={16} />{text && <span>{text}</span>}
    </button>
    <div ref={panel} id={id} popover="auto" role="menu" aria-label={label} className="cete_menu"
      onToggle={event => setOpen(event.currentTarget.matches(':popover-open'))}
      onClick={event => { if ((event.target as HTMLElement).closest('button')) panel.current?.hidePopover() }}
      onKeyDown={event => {
        if (event.key === 'Escape') return event.stopPropagation()
        const items = choices(event.currentTarget)
        const at = items.indexOf(document.activeElement as HTMLButtonElement)
        const next = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 }[event.key]
        if (next === undefined) return
        event.preventDefault()
        items[(next + items.length) % items.length]?.focus()
      }}>
      {open && children()}
    </div>
  </>
}

export function MenuItem({ icon, checked, touch, onClick, children }: {
  icon?: React.ComponentProps<typeof Icon>['name']
  /** Set for a choice in a group. */
  checked?: boolean
  /** Repeats an action that has its own button when a pointer can hover. */
  touch?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return <button type="button" role={checked === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={checked}
    className={touch ? 'cete_menu_touch' : undefined} onClick={onClick}>
    {icon && <Icon name={icon} size={15} />}<span>{children}</span>{checked && <Icon name="check" size={14} />}
  </button>
}
