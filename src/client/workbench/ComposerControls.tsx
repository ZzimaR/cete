import { useLayoutEffect, useRef, useState } from 'react'
import type { AgentPermissionPreset, PublicBotRecord } from '../../shared/types.ts'
import { initialWriteCwds } from '../WorkspaceFoldersField.tsx'
import { ReasoningWaves } from '../ReasoningWaves.tsx'
import { t } from '../i18n.ts'
import { Icon } from '../icons.tsx'
import { deepSeekIcon } from '../settings/deepseek-icon.ts'

/** The session choice that means the same as the agent's own setting, when there is one. */
export function defaultPermission(bot: PublicBotRecord): AgentPermissionPreset | undefined {
  if (bot.kind === 'room') return
  if (!window.ceteDesktop || bot.permissionPreset === 'read-only') return bot.permissionPreset
  const { writable, total } = folderAccess(bot)
  return writable === 0 ? 'read-only' : writable === total ? 'workspace-write' : undefined
}

function folderAccess(bot: PublicBotRecord) {
  const folders = [bot.cwd, ...(bot.extraCwds ?? [])]
  const permitted = initialWriteCwds(bot)
  return { writable: folders.filter(path => !path || permitted.includes(path)).length, total: folders.length }
}

export function permissionSummary(bot: PublicBotRecord) {
  if (bot.kind === 'room') return t("群聊权限")
  if (bot.mode === 'chat') return t("仅对话")
  if (bot.permissionPreset === 'read-only') return t("只读")
  if (window.ceteDesktop) {
    const { writable, total } = folderAccess(bot)
    return writable === 0 ? t("只读") : writable === total ? t("修改前确认") : t("按目录授权")
  }
  switch (bot.permissionPreset) {
    case 'auto': return t("自动审批")
    case 'danger-full-access': return t("完全访问")
    case 'workspace-write': return t("工作区内修改")
    default: return t("默认权限")
  }
}

export function PickerMenu({ id, label, children, onDismiss, anchor }: {
  id: string; label: string; anchor?: string; children: React.ReactNode; onDismiss?: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const placeNow = () => {
    const panel = ref.current
    const group = anchor ? document.getElementById(anchor) : panel?.parentElement?.querySelector('.cete_model_picker')
    if (!panel || !group) return
    const rect = group.getBoundingClientRect()
    panel.style.left = Math.max(8, Math.min((anchor ? rect.left : rect.right - panel.offsetWidth), innerWidth - panel.offsetWidth - 8)) + 'px'
    panel.style.top = Math.max(8, rect.top - panel.offsetHeight - 7) + 'px'
  }
  useLayoutEffect(() => {
    const panel = ref.current
    const group = anchor ? document.getElementById(anchor) : panel?.parentElement?.querySelector('.cete_model_picker')
    if (!open || !panel || !group) return
    placeNow()
    const observer = new ResizeObserver(placeNow)
    observer.observe(panel)
    observer.observe(group)
    window.addEventListener('resize', placeNow)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', placeNow)
    }
  }, [open, anchor])
  return <div ref={ref} id={id} popover="auto" role="dialog" aria-label={label} className="cete_model_menu"
    data-ready={open} onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation() }}
    onToggle={event => {
      const panel = event.currentTarget
      const shown = panel.matches(':popover-open')
      if (shown) placeNow()
      setOpen(shown)
      if (!shown) return onDismiss?.()
      const focus = panel.querySelector<HTMLElement>('input[type=range], input[type=search]')
        ?? panel.querySelector<HTMLElement>('[aria-pressed=true]') ?? panel.querySelector('button')
      panel.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest' })
      focus?.focus({ preventScroll: true })
    }}>
    <div className="cete_model_heading">{label}</div>
    {children}
  </div>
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

interface EffortConfig<T extends string> {
  id: string
  options: { id: T; name: string; short?: string }[]
  selected: T
  inherited?: boolean
  /** Name of the level used when nothing is chosen here. */
  standard?: string
  select: (id: T) => Promise<void>
  busy: boolean
  error: boolean
  reset?: () => void
}

function EffortMenu<T extends string>({ config, preview, setPreview }: {
  config: EffortConfig<T>
  preview?: number
  setPreview: (value?: number) => void
}) {
  const { id, options, selected, inherited, standard, select, busy, error, reset } = config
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
      document.getElementById(id)?.hidePopover()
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
  return <PickerMenu id={id} label={t("当前会话的推理强度")} onDismiss={cancel}>
    <div className="cete_effort_value" title={current.name}>
      <ReasoningWaves level={current.id} levels={levels} />
      <strong>{current.name}</strong>
    </div>
    <div className="cete_effort_track" data-drag={pointer.current !== null}>
      <div className="cete_effort_rail" aria-hidden="true">
        <EffortWater strength={position / Math.max(1, last)} />
        {levels.map((level, i) => <i key={level} style={{ left: percent(i) }} data-filled={i < position} />)}
        <span style={{ left: percent(position) }} />
      </div>
      <input type="range" aria-label={t("推理强度")} aria-valuetext={current.name}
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
    {!busy && preview !== undefined && pointer.current === null &&
      <div className="cete_effort_hint">{t("按 Enter 确认，Esc 取消")}</div>}
    {reset && <button type="button" className="cete_effort_reset" disabled={busy} onClick={reset}>
      <span>{t("跟随默认")}{standard && <small>{standard}</small>}</span>{inherited && <Icon name="check" size={15} />}
    </button>}
    {error && <div role="alert">{t("设置未保存")}</div>}
  </PickerMenu>
}

export function ProjectAccess({ bot, id, menu, summary }: { bot: PublicBotRecord; id: string; menu: string; summary?: string }) {
  const label = summary ?? permissionSummary(bot)
  const title = [bot.name, t("项目目录与权限"), label].join(' · ')
  return <button type="button" className="cete_project_access" id={id} popoverTarget={menu} title={title} aria-label={title}
    aria-haspopup="dialog">
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 2.5c2.6 1.9 5.4 2.9 8 3.4v5.3c0 4.7-3.4 8.2-8 10.3-4.6-2.1-8-5.6-8-10.3V5.9c2.6-.5 5.4-1.5 8-3.4Z" />
      <path d="m8.8 11.8 2.1 2.1 4.5-4.6" />
    </svg>
    {(bot.kind === 'room' || bot.mode === 'agent') && <span>{label}</span>}
  </button>
}

export function ModelControl<T extends string>({ model, deepSeek, reasoning, scope, onEdit, modelTarget }: {
  model: string
  deepSeek?: boolean
  reasoning?: EffortConfig<T>
  scope: string
  onEdit?: () => void
  modelTarget?: string
}) {
  const [preview, setPreview] = useState<number>()
  const saved = reasoning?.options.find(e => e.id === reasoning.selected)
  const effort = (preview !== undefined ? reasoning?.options[Math.round(preview)] : undefined) ?? saved
  const title = [model, scope].join(' · ')
  const effortTitle = [t("推理强度"), effort?.name, t("只用于当前会话")].join(' · ')
  return <>
    <div className="cete_model_picker" role="group" aria-label={t("模型与推理")}>
      <button type="button" className="cete_model_edit" title={title} aria-label={title}
        popoverTarget={modelTarget} onClick={onEdit} aria-haspopup="dialog">
        {deepSeek ? <img width="18" height="14" src={deepSeekIcon} alt="" /> : <Icon name="layers" size={15} />}
        <span className="cete_model_name">{deepSeek && model.startsWith('DeepSeek ')
          ? <><span className="cete_provider_name">DeepSeek </span>{model.slice(9)}</> : model}</span>
        <Icon name="chevronDown" size={12} />
      </button>
      {reasoning && effort && <button type="button" className="cete_effort_picker" title={effortTitle} aria-haspopup="dialog"
        aria-label={effortTitle} popoverTarget={reasoning.id}>
        <ReasoningWaves level={effort.id} levels={reasoning.options.map(e => e.id)} />
        <span>{effort.short ?? effort.name}</span>
      </button>}
    </div>
    {reasoning && <EffortMenu config={reasoning} preview={preview} setPreview={setPreview} />}
  </>
}
