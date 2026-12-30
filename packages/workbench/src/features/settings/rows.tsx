import { Tabs } from '../../components/ui/Tabs.tsx'
import { createContext, useContext, useEffect, useId, useState, type ReactNode } from 'react'
import { t } from '../../i18n/index.ts'
import { Icon } from '../../components/ui/icons.tsx'

/** Rows report each saved change here, so the page can confirm it in one place. */
export const SaveReport = createContext<(saved: boolean | 'saving') => void>(() => {})

/** A heading above its rows. Every settings section is built from these. */
export function SettingGroup({ title, note, action, children }: {
  title: string; note?: ReactNode; action?: ReactNode; children: ReactNode
}) {
  const id = useId()
  return <section className="cete_set_group" aria-labelledby={id}>
    <div className="cete_set_group_head">
      <h3 id={id}>{title}</h3>
      {action}
    </div>
    {note && <p className="cete_set_note">{note}</p>}
    <div className="cete_set_card">{children}</div>
  </section>
}

/** Name and explanation on the left, control on the right edge. Use `stacked` when the control needs the full width. */
export function SettingRow({ label, hint, stacked, children }: {
  label: ReactNode; hint?: ReactNode; stacked?: boolean; children?: ReactNode
}) {
  return <div className="cete_set_row" data-stacked={stacked || undefined}>
    <div className="cete_set_copy"><strong>{label}</strong>{hint && <span>{hint}</span>}</div>
    {children && <div className="cete_set_control">{children}</div>}
  </div>
}

export function Toggle({ label, hint, value, onChange, disabled }: {
  label: string; hint?: ReactNode; value: boolean; onChange: (value: boolean) => void; disabled?: boolean
}) {
  const id = useId()
  return <label className="cete_set_row cete_set_toggle">
    <span className="cete_set_copy"><strong>{label}</strong>{hint && <span id={id}>{hint}</span>}</span>
    <Switch label={label} describedBy={hint ? id : undefined} value={value} onChange={onChange} disabled={disabled} />
  </label>
}

export function Switch({ label, describedBy, value, onChange, disabled }: {
  label: string; describedBy?: string; value: boolean; onChange: (value: boolean) => void; disabled?: boolean
}) {
  return <input type="checkbox" role="switch" className="cete_set_switch" aria-label={label} aria-describedby={describedBy}
    checked={value} disabled={disabled} onChange={event => onChange(event.target.checked)} />
}

/** Two or three short options are shown side by side. Longer lists use a select. */
export function Choice<T extends string | number>({ label, hint, value, options, onChange, disabled, menu, stacked, swatches, controlRef }: {
  label: string; hint?: ReactNode; value: T; options: ReadonlyArray<readonly [T, string]>
  onChange: (value: T) => void; disabled?: boolean; menu?: boolean; stacked?: boolean
  /** Show each option's colors, looked up by its value in the styles. */
  swatches?: boolean; controlRef?: React.Ref<HTMLSelectElement>
}) {
  const id = useId()
  const isSelect = menu || options.length > 3
  const describedBy = hint ? id + '-hint' : undefined
  return <div className="cete_set_row" data-stacked={stacked || undefined}>
    <div className="cete_set_copy">
      {isSelect ? <label htmlFor={id}><strong>{label}</strong></label> : <strong>{label}</strong>}
      {hint && <span id={describedBy}>{hint}</span>}
    </div>
    <div className={swatches ? 'cete_set_control cete_swatch_pick' : 'cete_set_control'} data-swatch={swatches ? value : undefined}>
      {isSelect ? <select id={id} ref={controlRef} className="cete_input" aria-label={label} aria-describedby={describedBy}
        value={value} disabled={disabled} onChange={event => {
          const next = options.find(([option]) => String(option) === event.target.value)
          if (next) onChange(next[0])
        }}>
        {options.map(([option, name]) => <option key={option} value={option} data-swatch={swatches ? option : undefined}>{name}</option>)}
      </select> : <Tabs kind="choice" label={label} describedBy={describedBy} value={value} onChange={onChange} disabled={disabled}
        items={options.map(([option, name]) => ({ id: option, label: name }))} />}
    </div>
  </div>
}

/** Dragging only previews the number. The value is saved when the handle is released. */
export function Slider({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  const [draft, setDraft] = useState<number>()
  const commit = () => {
    if (draft === undefined) return
    setDraft(undefined)
    onChange(draft)
  }
  const shown = draft ?? value
  return <SettingRow label={label}>
    <input type="range" className="cete_set_slider" aria-label={label} aria-valuetext={shown + '%'} min={0} max={100} step={5} value={shown}
      onChange={event => setDraft(Number(event.target.value))} onPointerUp={commit} onKeyUp={commit} onBlur={commit} />
    <output className="cete_set_value">{shown}%</output>
  </SettingRow>
}

/** Choices that need a sentence each, one per line. */
export function RadioList<T extends string>({ label, value, options, onChange, disabled }: {
  label: string; value: T; options: ReadonlyArray<{ value: T; label: string; hint: ReactNode }>
  onChange: (value: T) => void; disabled?: boolean
}) {
  const id = useId()
  return <div className="cete_set_radios" role="radiogroup" aria-label={label}>
    {options.map(option => <label key={option.value} className="cete_set_radio">
      <input type="radio" name={id} aria-label={option.label} aria-describedby={id + option.value}
        checked={value === option.value} disabled={disabled} onChange={() => onChange(option.value)} />
      <span className="cete_set_copy"><strong>{option.label}</strong><span id={id + option.value}>{option.hint}</span></span>
    </label>)}
  </div>
}

/** Typed values are saved on Enter or when leaving the field. Escape restores the saved value. */
export function TextSetting({ label, hint, value, onSave, disabled, placeholder, maxLength, number, unit, stacked, children }: {
  label: string; hint?: ReactNode; value: string; onSave: (value: string) => Promise<boolean>
  disabled?: boolean; placeholder?: string; maxLength?: number
  /** `optional` lets the field be left empty. */
  number?: { min: number; max: number; optional?: boolean }; unit?: string; stacked?: boolean; children?: ReactNode
}) {
  const id = useId()
  const [draft, setDraft] = useState<string>()
  const [problem, setProblem] = useState('')
  useEffect(() => setDraft(undefined), [value])
  const commit = async () => {
    if (draft === undefined) return
    const next = draft.trim()
    if (next === value) { setDraft(undefined); setProblem(''); return }
    if (number && !(number.optional && !next) && !(next && Number.isInteger(Number(next)) && Number(next) >= number.min && Number(next) <= number.max)) {
      setProblem(t("Enter a whole number from {min} to {max}.", { min: number.min, max: number.max }))
      return
    }
    setProblem('')
    if (!await onSave(next)) setProblem(t("Could not save. Check the value and try again."))
  }
  const fieldId = id + '-input'
  return <div className="cete_set_row" data-stacked={stacked || undefined}>
    <div className="cete_set_copy"><label htmlFor={fieldId}><strong>{label}</strong></label>{hint && <span id={id}>{hint}</span>}
      {problem && <em role="alert">{problem}</em>}</div>
    <div className="cete_set_control">
      <span className="cete_set_field" data-number={number ? true : undefined}>
        <input id={fieldId} className="cete_input" aria-label={label} aria-describedby={hint ? id : undefined} aria-invalid={Boolean(problem)}
          spellCheck={false} inputMode={number ? 'numeric' : undefined} placeholder={placeholder} maxLength={maxLength}
          value={draft ?? value} disabled={disabled}
          onChange={event => { setDraft(event.target.value); setProblem('') }}
          onBlur={() => void commit()}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing) return
            if (event.key === 'Enter') { event.preventDefault(); void commit() }
            if (event.key === 'Escape' && draft !== undefined) { event.stopPropagation(); setDraft(undefined); setProblem('') }
          }} />
        {unit && <span>{unit}</span>}
      </span>
      {children}
    </div>
  </div>
}

/** Wrap an async save so its outcome reaches the page's status line. */
export function useReported() {
  const report = useContext(SaveReport)
  return async (work: Promise<boolean>) => {
    report('saving')
    const saved = await work.catch(() => false)
    report(saved)
    return saved
  }
}

export function SaveStatus({ state }: { state?: boolean | 'saving' }) {
  return <span className="cete_set_status" role="status" data-state={state}>
    {state === 'saving' ? t("Saving…") : state === undefined ? null : state ? <><Icon name="check" size={14} />{t("Saved")}</> : t("Could not save. The previous setting was restored.")}
  </span>
}
