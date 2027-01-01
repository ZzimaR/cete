import type { ReactNode } from 'react'
import { Icon } from './icons.tsx'

export interface TabItem<T> {
  id: T
  label: ReactNode
  icon?: React.ComponentProps<typeof Icon>['name']
  /** Shown before the label in place of an icon. */
  lead?: ReactNode
  /** Hidden when there is nothing to count. */
  count?: number
  title?: string
  disabled?: boolean
}

/**
 * The one row of options where exactly one is on. Arrow keys move the choice.
 * `tabs` switches what is shown below, `choice` answers a question in a form or filters a list.
 */
export function Tabs<T extends string | number>({ label, describedBy, value, items, onChange, kind = 'tabs', look = 'segment', fill, disabled, panel, className = '' }: {
  label: string
  describedBy?: string
  value: T
  items: ReadonlyArray<TabItem<T>>
  onChange: (value: T) => void
  kind?: 'tabs' | 'choice'
  /** A raised pill, an underline across a page or window, or a column of icons named by their `title`. */
  look?: 'segment' | 'line' | 'rail'
  /** Share the full width equally. */
  fill?: boolean
  disabled?: boolean
  /** Id of the panel below. It can name its tab as `panel + '-tab-' + value`. */
  panel?: string
  className?: string
}) {
  const tabs = kind === 'tabs'
  // A disabled selection (or a pending value) must still leave one way into the group.
  const entry = items.find(item => item.id === value && !item.disabled) ?? items.find(item => !item.disabled)
  const [row, option] = { segment: ['cete_segment', 'cete_segment_opt'], line: ['cete_line_tabs', 'cete_line_tab'], rail: ['cete_rail_tabs', 'cete_rail_tab'] }[look]
  return <div className={[row, className].join(' ').trim()} data-fill={fill || undefined}
    role={tabs ? 'tablist' : 'radiogroup'} aria-orientation={look === 'rail' ? 'vertical' : undefined}
    aria-label={label} aria-describedby={describedBy}
    onKeyDown={event => {
      const buttons = Array.from(event.currentTarget.querySelectorAll('button')).filter(button => !button.disabled)
      const at = buttons.indexOf(event.target as HTMLButtonElement)
      const next = { ArrowLeft: at - 1, ArrowUp: at - 1, ArrowRight: at + 1, ArrowDown: at + 1, Home: 0, End: buttons.length - 1 }[event.key]
      if (at < 0 || next === undefined) return
      event.preventDefault()
      const button = buttons[(next + buttons.length) % buttons.length]!
      button.focus()
      button.click()
    }}>
    {items.map(item => {
      const on = item.id === value
      return <button key={item.id} type="button" className={option} data-active={on} data-tab={item.id}
        {...(tabs ? { role: 'tab', 'aria-selected': on, id: panel && panel + '-tab-' + item.id, 'aria-controls': panel } : { role: 'radio', 'aria-checked': on })}
        tabIndex={!disabled && item === entry ? 0 : -1} disabled={disabled || item.disabled} title={item.title} onClick={() => onChange(item.id)}>
        {item.lead ?? (item.icon && <Icon name={item.icon} size={14} />)}
        <span className={look === 'rail' ? 'cete_sr_only' : undefined}>{item.label}</span>{!!item.count && <> <span className="cete_count">{item.count}</span></>}
      </button>
    })}
  </div>
}
