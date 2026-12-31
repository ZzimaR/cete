import { Notice } from '../../components/ui/Notice.tsx'
import { useId, useLayoutEffect, useRef, useState } from 'react'
import type { PublicBotRecord } from '@cete/contracts/types.ts'
import { ReasoningWaves } from './ReasoningWaves.tsx'
import { t } from '../../i18n/index.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { closePopover, Popover } from '../../components/ui/Popover.tsx'
import { ProviderLogo } from '../models/ProviderMark.tsx'
import { Switch } from '../settings/rows.tsx'

export function usePickerAction(edit: () => void) {
  const id = useId()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const close = () => document.getElementById(id)?.hidePopover()
  const run = async (fn: () => Promise<void>) => {
    if (busy) return
    setError('')
    setBusy(true)
    try { await fn() }
    catch (e) { setError(e instanceof Error ? e.message : t("Settings not saved")) }
    finally { setBusy(false) }
  }
  const settings = <button type="button" className="cete_menu_row cete_model_settings" onClick={() => {
    close(); edit()
  }}><Icon name="settings" size={15} />{t("Advanced")}</button>
  return { id, close, busy, run, error, clearError: () => setError(''), settings }
}

/** Opens above the message box, with its name on top. */
export function PickerMenu({ id, label, children, onDismiss, align = 'end' }: {
  id: string; label: string; align?: 'start' | 'end'; children: React.ReactNode; onDismiss?: () => void
}) {
  return <Popover id={id} label={label} side="above" align={align} className="cete_model_menu" onChange={open => { if (!open) onDismiss?.() }}>
    <div className="cete_menu_title">{label}</div>
    {children}
  </Popover>
}

/** Two overlapping swells. Change speed without jumping to a different phase mid-drag. */
function EffortWater({ strength }: { strength: number }) {
  const water = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const node = water.current!
    const panel = node.closest('[popover]')
    const sync = () => {
      const rate = .38 + 1.45 * strength * strength
      for (const animation of node.getAnimations({ subtree: true })) animation.updatePlaybackRate(rate)
    }
    sync()
    panel?.addEventListener('toggle', sync)
    return () => panel?.removeEventListener('toggle', sync)
  }, [strength])
  // One wavelength is 40 px. At the top of the dial, the face steepens and catches light.
  const swell = .3 + 5 * strength ** 1.6
  const face = 10 - strength * 6
  return <div ref={water} className="cete_effort_water" style={{ width: (100 * strength) + '%' }}>
    {strength > 0 && <svg width="360" height="18" viewBox="0 0 360 18">
      <path d={'M0 7' + ('q10 ' + (-1.75 * swell) + ' 20 0t20 0').repeat(9) + 'V18H0Z'} />
      <path d={'M0 ' + (10 + swell) + ('c12 0 ' + (20 - face) + ' ' + (-2 * swell) + ' 20 ' +
        (-2 * swell) + 's8 ' + (2 * swell) + ' 20 ' + (2 * swell)).repeat(9) + 'V19H0Z'}
        stroke="white" strokeOpacity={Math.max(0, strength * 2 - 1.3)} strokeWidth="1.2" />
    </svg>}
  </div>
}

export interface EffortConfig<T extends string> {
  options: { id: T; name: string }[]
  selected: T
  inherited?: boolean
  /** Name of the level used when nothing is chosen here. */
  standard?: string
  select: (id: T) => Promise<void>
  reset?: () => void
}

/** Only for models that offer quicker replies for more of the allowance. */
interface SpeedConfig {
  fast: boolean
  set: (fast: boolean) => void
}

/** The one control for strength. The water follows the handle. */
export function EffortDial<T extends string>({ config, busy, held = false, stayOpen = false, preview, setPreview, close }: {
  config: EffortConfig<T>
  busy: boolean
  /** The button that opened it is being dragged and moves the handle. */
  held?: boolean
  /** Keep the panel open after choosing a level; the user closes it by clicking outside or pressing Escape. */
  stayOpen?: boolean
  preview?: number
  setPreview: (value?: number) => void
  close: () => void
}) {
  const { options, selected, inherited, standard, select, reset } = config
  const levels = options.map(e => e.id)
  const last = options.length - 1
  const pointer = useRef<number | null>(null)
  const position = Math.min(last, preview ?? Math.max(0, levels.indexOf(selected)))
  const index = Math.min(last, Math.round(position))
  const current = options[index]
  if (!current) return null
  const cancel = () => {
    pointer.current = null
    setPreview(undefined)
  }
  const commit = (value: number) => {
    pointer.current = null
    const next = Math.round(value)
    const option = options[next]
    if (!option || busy) return cancel()
    if (!inherited && option.id === selected) {
      if (!stayOpen) close()
      return cancel()
    }
    // Keep both labels on the chosen level while the host persists the setting.
    setPreview(next)
    void select(option.id).finally(cancel)
  }
  // Track the pointer continuously, but expose and persist only real model levels.
  const locate = (event: React.PointerEvent<HTMLInputElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    return Math.max(0, Math.min(last, last * (event.clientX - rect.left - 14) / Math.max(1, rect.width - 28)))
  }
  const percent = (value: number) => (100 * value / Math.max(1, last)) + '%'
  const dragged = held || pointer.current !== null
  const typing = !busy && preview !== undefined && !dragged
  return <>
    {stayOpen && <div className="cete_effort_head">
      <span>{typing ? t("Enter to apply, Esc to cancel") : t("Reasoning effort")}</span>
      <strong title={current.name}><ReasoningWaves level={current.id} levels={levels} />{current.name}</strong>
    </div>}
    <div className="cete_effort_track" data-drag={dragged}>
      <div className="cete_effort_rail" aria-hidden="true">
        <EffortWater strength={position / Math.max(1, last)} />
        {levels.map((level, i) => <i key={level} style={{ left: percent(i) }} data-filled={i < position} />)}
        <span style={{ left: percent(position) }} />
      </div>
      <input type="range" aria-label={t("Reasoning effort")} aria-valuetext={current.name}
        min={0} max={last} step={1} value={index} disabled={busy || !last}
        onPointerDown={event => {
          if (!event.isPrimary || event.button !== 0 || busy || !last) return
          event.preventDefault()
          event.currentTarget.focus({ preventScroll: true })
          event.currentTarget.setPointerCapture(event.pointerId)
          pointer.current = event.pointerId
          setPreview(locate(event))
        }}
        onPointerMove={event => {
          if (event.pointerId === pointer.current) setPreview(locate(event))
        }}
        onPointerUp={event => {
          if (event.pointerId === pointer.current) commit(locate(event))
        }}
        onLostPointerCapture={() => { if (pointer.current !== null) cancel() }} onPointerCancel={cancel}
        onChange={event => { if (pointer.current === null) setPreview(event.target.valueAsNumber) }}
        onKeyDown={event => {
          if (event.key === 'Escape') cancel()
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            commit(index)
          }
        }} />
    </div>
    <div className="cete_effort_stops">
      {options.map((option, i) => <button type="button" key={option.id} style={{ left: percent(i) }}
        title={option.name} aria-pressed={i === index} disabled={busy} onClick={() => commit(i)}>{option.name}</button>)}
    </div>
    {reset && <button type="button" className="cete_menu_row cete_effort_reset" aria-pressed={inherited} disabled={busy} onClick={reset}>
      <span>{t("Use the default")}{standard && <small>{standard}</small>}</span>{inherited && <Icon name="check" size={15} />}
    </button>}
  </>
}

export function ProjectAccess({ bot, menu, label }: { bot: PublicBotRecord; menu: string; label: string }) {
  const title = [bot.name, t("Project folders and permissions"), label].join(' · ')
  return <button type="button" className="cete_project_access" popoverTarget={menu} title={title} aria-label={title}
    aria-haspopup="dialog">
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 2.5c2.6 1.9 5.4 2.9 8 3.4v5.3c0 4.7-3.4 8.2-8 10.3-4.6-2.1-8-5.6-8-10.3V5.9c2.6-.5 5.4-1.5 8-3.4Z" />
      <path d="m8.8 11.8 2.1 2.1 4.5-4.6" />
    </svg>
    {(bot.kind === 'room' || bot.mode === 'agent') && <span>{label}</span>}
  </button>
}

export function ModelControl<T extends string>({ model, provider, reasoning, speed, effortId, busy, failed, scope, onEdit, modelTarget }: {
  model: string
  /** Where the model comes from. Its logo stands in front of the name. */
  provider?: string
  reasoning?: EffortConfig<T>
  speed?: SpeedConfig
  /** Id of the panel for strength and speed. */
  effortId: string
  busy: boolean
  failed: boolean
  scope: string
  onEdit?: () => void
  modelTarget?: string
}) {
  const [preview, setPreview] = useState<number>()
  const saved = reasoning?.options.find(e => e.id === reasoning.selected)
  const effort = (preview !== undefined ? reasoning?.options[Math.round(preview)] : undefined) ?? saved
  const title = [model, scope].join(' · ')
  const effortTitle = [effort && t("Reasoning effort"), effort?.name, speed?.fast && t("Fast mode"), t("Only this session")].filter(Boolean).join(' · ')
  return <>
    <div className="cete_model_picker" data-popover-anchor="" role="group" aria-label={t("Model and reasoning")}>
      <button type="button" className="cete_model_edit" title={title} aria-label={title}
        popoverTarget={modelTarget} onClick={onEdit} aria-haspopup="dialog">
        <ProviderLogo id={provider} fallback={<Icon name="layers" size={15} />} />
        <span className="cete_model_name">{model.startsWith('DeepSeek ')
          ? <><span className="cete_provider_name">DeepSeek </span>{model.slice(9)}</> : model}</span>
        <Icon name="chevronDown" size={12} />
      </button>
      {(effort || speed) && <button type="button" className="cete_effort_picker" data-popover-anchor="" title={effortTitle} aria-haspopup="dialog"
        aria-label={effortTitle} popoverTarget={effortId}>
        {speed?.fast && <Icon name="bolt" size={14} className="cete_fast_mark" />}
        {effort && !speed?.fast && <ReasoningWaves level={effort.id} levels={reasoning!.options.map(e => e.id)} />}
        <span>{effort?.name ?? (speed?.fast ? t("Fast") : t("Standard"))}</span>
      </button>}
    </div>
    {(effort || speed) && <Popover id={effortId} label={t("Effort for this session")} side="above" align="center" className="cete_model_menu cete_effort_menu"
      onChange={open => { if (!open) setPreview(undefined) }}>
      {reasoning && <EffortDial stayOpen close={() => closePopover(effortId)} config={reasoning} busy={busy} preview={preview} setPreview={setPreview} />}
      {speed && <label className="cete_effort_speed">
        <Icon name="bolt" size={16} />
        <span>{t("Fast mode")}<small>{t("Quicker replies that use your plan faster")}</small></span>
        <Switch label={t("Fast mode")} value={speed.fast} disabled={busy} onChange={speed.set} />
      </label>}
      {failed && <Notice tone="error">{t("Settings not saved")}</Notice>}
    </Popover>}
  </>
}
