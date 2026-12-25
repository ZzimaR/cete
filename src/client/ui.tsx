import { t } from './i18n.ts'
import React, { useEffect, useId, useRef, useState } from 'react'
import { Icon } from './icons.tsx'

export interface SelectOption {
  value: string
  label: string
  hint?: string
  sub?: string
  leading?: React.ReactNode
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
      if (e.key === 'Escape' && !e.isComposing) {
        e.preventDefault()
        e.stopPropagation()
        setOpen(false)
      }
    }
    window.addEventListener('mousedown', onPointerDown)
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      window.removeEventListener('mousedown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown, true)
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
        <span className="cete_select_value">
          {selected?.leading ? <span className="cete_select_leading">{selected.leading}</span> : null}
          <span className="cete_select_value_text">{selected ? selected.label : placeholder}</span>
        </span>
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
                  {opt.leading ? <span className="cete_select_leading">{opt.leading}</span> : null}
                  <span className="cete_select_option_body">
                    <span className="cete_select_option_row">
                      <span className="cete_select_option_label">{opt.label}</span>
                      {opt.hint ? <span className="cete_select_option_hint">{opt.hint}</span> : null}
                    </span>
                    {opt.sub ? <span className="cete_select_option_sub">{opt.sub}</span> : null}
                  </span>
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

export function TagChipsInput({
  values,
  onChange,
  placeholder = t("输入后按回车添加…"),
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
            aria-label={t("移除 {tag}", { tag })}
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
        placeholder={values.length === 0 ? placeholder : t("继续添加…")}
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
