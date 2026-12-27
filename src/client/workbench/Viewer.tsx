import { useEffect, useId, useRef, useState } from 'react'
import { menuHighlight } from '../menuHighlight.ts'
import { t } from '../i18n.ts'
import { Icon } from '../icons.tsx'

/** The workbench only consumes display data. Each host owns its account lifecycle. */
export interface ViewerIdentity {
  name?: string
  avatarUrl?: string
  source: string
}

const nicknameKey = 'cete.localNickname'

function localName() {
  try { return localStorage.getItem(nicknameKey)?.trim().slice(0, 32) ?? '' } catch { return '' }
}

function Portrait({ name, url }: { name: string; url?: string }) {
  const [failed, setFailed] = useState(false)
  return <span className="cete_viewer_avatar" aria-hidden="true">
    {url && !failed
      ? <img src={url} alt="" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
      : Array.from(name)[0]?.toUpperCase() || <Icon name="user" size={18} />}
  </span>
}

export function Viewer({ identity, subtitle, statusTone, onUsage, onGuide }: {
  identity?: ViewerIdentity
  subtitle?: string
  statusTone?: 'ok' | 'warn'
  onUsage: () => void
  onGuide: () => void
}) {
  const [nickname, setNickname] = useState(localName)
  const [draft, setDraft] = useState<string>()
  const [open, setOpen] = useState(false)
  const [temporary, setTemporary] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const panel = useId()
  const name = (identity ? identity.name : nickname) || t("我")
  const close = (restore = false) => {
    setOpen(false)
    setDraft(undefined)
    if (restore) trigger.current?.focus()
  }
  useEffect(() => {
    const changed = (event: StorageEvent) => {
      if (event.key === nicknameKey || !event.key) setNickname(localName())
    }
    window.addEventListener('storage', changed)
    return () => window.removeEventListener('storage', changed)
  }, [])
  useEffect(() => { close() }, [identity])
  useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) close()
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])
  return <div ref={root} className="cete_viewer_wrap" onKeyDown={event => {
    if (open && event.key === 'Escape' && !event.nativeEvent.isComposing) {
      event.stopPropagation()
      close(true)
    }
  }} onBlur={event => {
    if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) close()
  }}>
    <button className="cete_viewer" type="button" ref={trigger} aria-expanded={open} aria-controls={open ? panel : undefined}
      title={subtitle ? `${name} · ${subtitle}` : name} onClick={() => open ? close() : setOpen(true)}>
      <Portrait key={identity?.avatarUrl} name={identity ? identity.name ?? '' : nickname} url={identity?.avatarUrl} />
      <span className="cete_viewer_copy">
        <span className="cete_viewer_row"><bdi>{name}</bdi><Icon name="chevronDown" size={12} /></span>
        {subtitle && <span className="cete_viewer_sub" data-tone={statusTone}><i aria-hidden="true" />{subtitle}</span>}
      </span>
    </button>
    {open && <div id={panel} className="cete_viewer_options cete_tracking" {...menuHighlight}>
      <small>{identity?.source ?? (temporary ? t("仅本次有效") : t("本机资料"))}</small>
      {!identity && (draft === undefined ? <button type="button" onClick={() => setDraft(nickname)}>
        <Icon name="edit" size={15} />{t("编辑本机昵称")}
      </button> : <form onSubmit={event => {
        event.preventDefault()
        const next = draft.trim()
        setNickname(next)
        try {
          if (next) localStorage.setItem(nicknameKey, next)
          else localStorage.removeItem(nicknameKey)
          setTemporary(false)
        } catch { setTemporary(true) }
        close(true)
      }}>
        <input className="cete_input" autoFocus maxLength={32} aria-label={t("本机昵称")}
          placeholder={t("本机昵称")} value={draft} onChange={event => setDraft(event.target.value)} />
        <button type="submit" aria-label={t("保存昵称")}><Icon name="check" size={16} /></button>
      </form>)}
      <button type="button" onClick={() => { close(); onUsage() }}>
        <Icon name="chart" size={15} />{t("用量与预算")}
      </button>
      <button type="button" onClick={() => { close(); onGuide() }}>
        <Icon name="book" size={15} />{t("使用指南")}
      </button>
    </div>}
  </div>
}
