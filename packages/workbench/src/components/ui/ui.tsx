import { t } from '../../i18n/index.ts'
import React, { useId, useRef, useState } from 'react'
import { Icon } from './icons.tsx'

export interface SelectOption {
  value: string
  label: string
  /** Shown under the name while the list is open. */
  sub?: string
  leading?: React.ReactNode
  disabled?: boolean
}

/** The browser's own select, so the keyboard, touch and long lists work. `styles/select.ts` draws it. */
export function CeteSelect({ value, options, onChange, placeholder = t("Choose…"), disabled, ariaLabel, compact }: {
  value: string
  options: readonly SelectOption[]
  onChange: (value: string) => void
  placeholder?: string
  disabled?: boolean
  ariaLabel?: string
  compact?: boolean
}) {
  const selected = options.find(option => option.value === value)
  return <span className={compact ? 'cete_select cete_select_compact' : 'cete_select'}>
    {selected?.leading && <span className="cete_select_leading" aria-hidden="true">{selected.leading}</span>}
    <select className="cete_input" aria-label={ariaLabel} disabled={disabled} value={selected ? value : ''}
      onChange={event => onChange(event.target.value)}>
      {!selected && <option value="" disabled hidden>{placeholder}</option>}
      {options.map(option => <option key={option.value} value={option.value} disabled={option.disabled} data-sub={option.sub} title={option.sub}>
        {option.leading}<span>{option.label}</span>
      </option>)}
    </select>
  </span>
}

export function TagChipsInput({
  values,
  onChange,
  placeholder = t("Type and press Enter to add…"),
  ariaLabel,
}: {
  values: readonly string[]
  onChange: (next: string[]) => void
  placeholder?: string
  ariaLabel?: string
}) {
  const [draft, setDraft] = useState('')
  const inputRef = useRef<HTMLInputElement | null>(null)

  const commit = (raw: string) => {
    const parts = raw.split(/[,，\r\n]+/).map(s => s.trim()).filter(Boolean)
    if (!parts.length) return
    const next = [...values]
    for (const part of parts) {
      if (!next.includes(part)) next.push(part)
    }
    onChange(next)
    setDraft('')
  }

  return (
    <div
      className="cete_tag_input"
      onClick={() => inputRef.current?.focus()}
    >
      {values.map((tag, idx) => (
        <span key={`${tag}:${idx}`} className="cete_tag_chip">
          <span>{tag}</span>
          <button
            type="button"
            className="cete_tag_chip_x"
            aria-label={t("Remove {tag}", { tag })}
            onClick={(e) => {
              e.stopPropagation()
              onChange(values.filter((_, i) => i !== idx))
            }}
          >
            <Icon name="x" size={11} />
          </button>
        </span>
      ))}
      <input
        ref={inputRef}
        className="cete_tag_field"
        value={draft}
        aria-label={ariaLabel}
        placeholder={values.length === 0 ? placeholder : t("Add another…")}
        onChange={e => setDraft(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter' || e.key === ',' || e.key === '，') {
            if (!draft.trim()) return
            e.preventDefault()
            commit(draft)
          } else if (e.key === 'Backspace' && !draft && values.length > 0) {
            onChange(values.slice(0, -1))
          }
        }}
        onBlur={() => {
          if (draft.trim()) commit(draft)
        }}
        onPaste={e => {
          const text = e.clipboardData.getData('text')
          if (/[,，\r\n]/.test(text)) {
            e.preventDefault()
            commit(draft + text)
          }
        }}
      />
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

/** Said in place of a list that has nothing in it. */
export function Empty({ lead, title, fill, children }: { lead?: React.ReactNode; title?: string; fill?: boolean; children: React.ReactNode }) {
  return <div className="cete_empty" role="status" data-fill={fill || undefined}>{lead}{title && <strong>{title}</strong>}<span>{children}</span></div>
}
