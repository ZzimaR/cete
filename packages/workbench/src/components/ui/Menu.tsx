import { useId, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { Icon } from './icons.tsx'
import { Popover } from './Popover.tsx'

type IconName = React.ComponentProps<typeof Icon>['name']

/** A button that opens a list of actions or choices. */
export function MenuButton({ label, text, icon = 'more', className = 'cete_icon_btn', menuClass = '', side, align = 'end', filtered, disabled, face, children }: {
  label: string
  text?: string
  icon?: IconName
  className?: string
  menuClass?: string
  side?: 'above' | 'below'
  align?: 'start' | 'end'
  filtered?: boolean
  disabled?: boolean
  /** Replaces the icon and text on the button. */
  face?: ReactNode
  children: () => ReactNode
}) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const [entry, setEntry] = useState<'first' | 'last'>()
  return <>
    <button type="button" className={className} popoverTarget={id} disabled={disabled} title={text ? undefined : label} aria-label={text ? undefined : label}
      aria-haspopup="menu" aria-expanded={open} data-filtered={filtered || undefined}
      onKeyDown={event => {
        if (open || event.altKey || event.metaKey || event.ctrlKey || !['ArrowDown', 'ArrowUp'].includes(event.key)) return
        event.preventDefault()
        setEntry(event.key === 'ArrowUp' ? 'last' : 'first')
        event.currentTarget.click()
      }}>
      {face ?? <><Icon name={icon} size={16} />{text && <span>{text}</span>}</>}
    </button>
    <Popover id={id} label={label} role="menu" className={'cete_menu ' + menuClass} side={side} align={align} entry={entry}
      onChange={shown => { setOpen(shown); if (!shown) setEntry(undefined) }}
      onClick={event => { if ((event.target as HTMLElement).closest('button')) event.currentTarget.hidePopover() }}>
      {children}
    </Popover>
  </>
}

export interface MenuPoint { x: number; y: number; anchor: HTMLElement }

/** Right-click, keyboard and an explicit action button all open the same row menu. */
export function useContextMenu<T>() {
  const [menu, setMenu] = useState<{ point: MenuPoint; row: T }>()
  const openMenu = (row: T, anchor: HTMLElement) => {
    const box = anchor.getBoundingClientRect()
    setMenu({ row, point: { anchor, x: box.right, y: box.bottom } })
  }
  const bindings = (row: T) => {
    function show(event: MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>) {
      event.preventDefault()
      const anchor = event.currentTarget
      anchor.focus({ preventScroll: true })
      const box = anchor.getBoundingClientRect()
      const pointer = 'clientX' in event && (event.clientX || event.clientY)
      setMenu({ row, point: { anchor, x: pointer ? event.clientX : box.left, y: pointer ? event.clientY : box.bottom } })
    }
    return {
      onContextMenu: show,
      onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
        if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) show(e)
      },
    }
  }
  return { bindings, openMenu, menu, close: () => setMenu(undefined) }
}

export function ContextMenu({ point, label, close, children }: {
  point: MenuPoint; label: string; close: () => void; children: ReactNode
}) {
  const id = useId()
  return <Popover id={id} point={point} label={label} role="menu" className="cete_menu"
    onChange={open => { if (!open) close() }}
    onKeyDown={event => { if (event.key === 'Escape') point.anchor.focus({ preventScroll: true }) }}
    onClick={event => { if ((event.target as HTMLElement).closest('button')) event.currentTarget.hidePopover() }}>
    {children}
  </Popover>
}

export function MenuItem({ icon, checked, touch, disabled, hint, onClick, children }: {
  icon?: IconName
  /** Set for a choice in a group. */
  checked?: boolean
  /** Repeats an action that has its own button when a pointer can hover. */
  touch?: boolean
  disabled?: boolean
  /** One line that explains the choice. */
  hint?: ReactNode
  onClick: () => void
  children: ReactNode
}) {
  return <button type="button" role={checked === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={checked} disabled={disabled}
    className={touch ? 'cete_menu_row cete_menu_touch' : 'cete_menu_row'} onClick={onClick}>
    {icon && <Icon name={icon} size={15} />}<span>{hint ? <b>{children}</b> : children}{hint && <em>{hint}</em>}</span>{checked && <Icon name="check" size={14} />}
  </button>
}
