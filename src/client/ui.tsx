import { t } from './i18n.ts'
import React, { useEffect, useId, useRef, useState } from 'react'
import { Icon } from './icons.tsx'

export interface SelectOption {
  value: string
  label: string
  hint?: string
  disabled?: boolean
}

export function CeteSelect({
  value,
  options,
  onChange,
  placeholder = t("请选择…"),
  disabled = false,
  ariaLabel,
  compact = false,
}: {
  value: string
  options: readonly SelectOption[]
  onChange: (value: string) => void
  placeholder?: string
  disabled?: boolean
  ariaLabel?: string
  compact?: boolean
}) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const listId = useId()
  const selected = options.find(opt => opt.value === value)

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setOpen(false)
      }
    }
    window.addEventListener('mousedown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('mousedown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  return (
    <div className={`cete_select${compact ? ' cete_select_compact' : ''}`} ref={rootRef} data-open={open}>
      <button
        type="button"
        className="cete_select_trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => setOpen(v => !v)}
      >
        <span className="cete_select_value">{selected ? selected.label : placeholder}</span>
        <span className="cete_select_chevron" aria-hidden="true">
          <Icon name="chevronDown" size={14} />
        </span>
      </button>
      {open ? (
        <div id={listId} className="cete_select_menu" role="listbox" aria-label={ariaLabel}>
          {options.map(opt => {
            const isSelected = opt.value === value
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                disabled={opt.disabled}
                className="cete_select_option"
                data-selected={isSelected}
                onClick={() => {
                  onChange(opt.value)
                  setOpen(false)
                }}
              >
                <span className="cete_select_option_main">
                  <span className="cete_select_option_label">{opt.label}</span>
                  {opt.hint ? <span className="cete_select_option_hint">{opt.hint}</span> : null}
                </span>
                {isSelected ? <Icon name="check" size={13} /> : null}
              </button>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}

export function SmoothCollapse({
  title,
  defaultOpen = false,
  className = '',
  children,
}: {
  title: React.ReactNode
  defaultOpen?: boolean
  className?: string
  children: React.ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)
  const regionId = useId()
  return (
    <div className={`cete_disclosure${className ? ` ${className}` : ''}`} data-open={open}>
      <button
        type="button"
        className="cete_collapse_trigger"
        aria-expanded={open}
        aria-controls={regionId}
        onClick={() => setOpen(v => !v)}
      >
        <span className="cete_collapse_chevron" aria-hidden="true">
          <Icon name="chevronRight" size={13} />
        </span>
        <span className="cete_collapse_title">{title}</span>
      </button>
      <div id={regionId} className="cete_collapse_region" aria-hidden={!open} inert={!open}>
        <div className="cete_collapse_inner">
          <div className="cete_collapse_body">
            {children}
          </div>
        </div>
      </div>
    </div>
  )
}
