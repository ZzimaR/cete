import { useId, useState, type ReactNode } from 'react'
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
  return <>
    <button type="button" className={className} popoverTarget={id} disabled={disabled} title={text ? undefined : label} aria-label={text ? undefined : label}
      aria-haspopup="menu" aria-expanded={open} data-filtered={filtered || undefined}>
      {face ?? <><Icon name={icon} size={16} />{text && <span>{text}</span>}</>}
    </button>
    <Popover id={id} label={label} role="menu" className={'cete_menu ' + menuClass} side={side} align={align} onChange={setOpen}
      onClick={event => { if ((event.target as HTMLElement).closest('button')) event.currentTarget.hidePopover() }}>
      {children}
    </Popover>
  </>
}

export interface MenuPoint { x: number; y: number; anchor: HTMLElement }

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
