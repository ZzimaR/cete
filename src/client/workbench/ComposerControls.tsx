import { useLayoutEffect, useRef, useState } from 'react'
import { waveCount } from '../../shared/reasoning.ts'
import type { PublicBotRecord } from '../../shared/types.ts'
import { initialWriteCwds } from '../WorkspaceFoldersField.tsx'
import { ReasoningWaves } from '../ReasoningWaves.tsx'
import { t } from '../i18n.ts'
import { Icon } from '../icons.tsx'
import { deepSeekIcon } from '../settings/deepseek-icon.ts'

function permissionSummary(bot: PublicBotRecord) {
  if (bot.kind === 'room') return t("频道权限")
  if (bot.mode === 'chat') return t("仅对话")
  if (bot.permissionPreset === 'read-only') return t("只读")
  if (window.ceteDesktop) {
    const folders = [bot.cwd, ...(bot.extraCwds ?? [])]
    const permitted = initialWriteCwds(bot)
    const count = folders.filter(path => !path || permitted.includes(path)).length
    return count === 0 ? t("只读") : count === folders.length ? t("修改前确认") : t("按目录授权")
  }
  switch (bot.permissionPreset) {
    case 'auto': return t("自动审批")
    case 'danger-full-access': return t("完全访问")
    case 'workspace-write': return t("工作区内修改")
    default: return t("默认权限")
  }
}

export function PickerMenu({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  useLayoutEffect(() => {
    const panel = ref.current
    const group = panel?.parentElement?.querySelector('.cete_model_picker')
    if (!open || !panel || !group) return
    const place = () => {
      const rect = group.getBoundingClientRect()
      panel.style.left = Math.max(8, Math.min(rect.right - panel.offsetWidth, innerWidth - panel.offsetWidth - 8)) + 'px'
      panel.style.top = Math.max(8, rect.top - panel.offsetHeight - 7) + 'px'
    }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(panel)
    observer.observe(group)
    window.addEventListener('resize', place)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', place)
    }
  }, [open])
  return <div ref={ref} id={id} popover="auto" role="dialog" aria-label={label} className="cete_model_menu"
    data-ready={open} onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation() }}
    onToggle={event => {
      const panel = event.currentTarget
      const shown = panel.matches(':popover-open')
      setOpen(shown)
      if (shown) (panel.querySelector<HTMLButtonElement>('[aria-pressed=true]') ??
        panel.querySelector('button'))?.focus({ preventScroll: true })
    }}>
    <div className="cete_model_heading">{label}</div>
    {children}
  </div>
}

export function EffortMenu<T extends string>({ id, options, selected, select, busy, error, reset }: {
  id: string
  options: { id: T; name: string; short?: string }[]
  selected?: T
  select: (id: T) => void
  busy: boolean
  error: boolean
  reset?: () => void
}) {
  const levels = options.map(e => e.id)
  return <PickerMenu id={id} label={t("推理强度")}>
    <div className="cete_effort_steps">
      {options.map(value => <button type="button" key={value.id} aria-pressed={value.id === selected} disabled={busy}
        title={value.name} aria-label={value.name} onClick={() => select(value.id)}>
        {waveCount(value.id, levels) === 0 ? <svg width="18" height="18" viewBox="0 0 20 20" fill="none"
          stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
          <circle cx="10" cy="10" r="7" /><path d="m5 15 10-10" />
        </svg> : <ReasoningWaves level={value.id} levels={levels} />}
        <span>{value.short ?? value.name}</span>
      </button>)}
    </div>
    {reset && <button type="button" className="cete_effort_reset" disabled={busy} onClick={reset}>
      <span>{t("跟随宿主")}</span>{!selected && <Icon name="check" size={15} />}
    </button>}
    {error && <div role="alert">{t("设置未保存")}</div>}
  </PickerMenu>
}

export function ProjectAccess({ bot, edit }: { bot: PublicBotRecord; edit: () => void }) {
  const label = permissionSummary(bot)
  const title = [bot.name, t("项目目录与权限"), label].join(' · ')
  return <button type="button" className="cete_project_access" title={title} aria-label={title}
    aria-haspopup="dialog" onClick={edit}>
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 2.5c2.6 1.9 5.4 2.9 8 3.4v5.3c0 4.7-3.4 8.2-8 10.3-4.6-2.1-8-5.6-8-10.3V5.9c2.6-.5 5.4-1.5 8-3.4Z" />
      <path d="m8.8 11.8 2.1 2.1 4.5-4.6" />
    </svg>
    {bot.mode === 'agent' && bot.kind === 'bot' && <span>{label}</span>}
  </button>
}

export function ModelControl({ model, deepSeek, effort, levels, scope, onEdit, modelTarget, effortTarget }: {
  model: string
  deepSeek?: boolean
  effort?: { id: string; name: string }
  levels: string[]
  scope: string
  onEdit?: () => void
  modelTarget?: string
  effortTarget?: string
}) {
  const title = [model, effort?.name, scope].filter(Boolean).join(' · ')
  return <div className="cete_model_picker" role="group" aria-label={t("模型与推理")}>
    <button type="button" className="cete_model_edit" title={title} aria-label={title}
      popoverTarget={modelTarget} onClick={onEdit} aria-haspopup="dialog">
      {deepSeek ? <img width="18" height="14" src={deepSeekIcon} alt="" /> : <Icon name="layers" size={15} />}
      <span className="cete_model_name">{deepSeek && model.startsWith('DeepSeek ')
        ? <><span className="cete_provider_name">DeepSeek </span>{model.slice(9)}</> : model}</span>
      <Icon name="chevronDown" size={12} />
    </button>
    {effort && <button type="button" className="cete_effort_picker" title={title} aria-haspopup="dialog"
      aria-label={t("推理强度") + ' · ' + effort.name} popoverTarget={effortTarget} onClick={effortTarget ? undefined : onEdit}>
      <ReasoningWaves level={effort.id} levels={levels} />
      <span>{effort.name}</span>
    </button>}
  </div>
}
