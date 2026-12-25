import { useEffect, useState } from 'react'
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

function LocalViewer() {
  const [nickname, setNickname] = useState(localName)
  const [draft, setDraft] = useState<string>()
  const [temporary, setTemporary] = useState(false)
  useEffect(() => {
    const changed = (event: StorageEvent) => {
      if (event.key === nicknameKey || !event.key) setNickname(localName())
    }
    window.addEventListener('storage', changed)
    return () => window.removeEventListener('storage', changed)
  }, [])
  if (draft !== undefined) return <form className="cete_viewer" onSubmit={event => {
    event.preventDefault()
    const next = draft.trim()
    setNickname(next)
    try {
      if (next) localStorage.setItem(nicknameKey, next)
      else localStorage.removeItem(nicknameKey)
      setTemporary(false)
    } catch { setTemporary(true) }
    setDraft(undefined)
  }} onKeyDown={event => {
    if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
      event.stopPropagation()
      setDraft(undefined)
    }
  }} onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) setDraft(undefined)
  }}>
    <input className="cete_input" autoFocus maxLength={32} aria-label={t("本机昵称")}
      placeholder={t("本机昵称")} value={draft} onChange={event => setDraft(event.target.value)} />
    <button type="submit" className="cete_icon_btn" aria-label={t("保存昵称")}><Icon name="check" /></button>
  </form>
  return <button type="button" className="cete_viewer" title={t("编辑本机昵称")} onClick={() => setDraft(nickname)}>
    <Portrait name={nickname} />
    <span className="cete_viewer_text"><b>{nickname || t("我")}</b>
      <small>{temporary ? t("仅本次有效") : t("本机资料")}</small></span>
  </button>
}

export function Viewer({ identity }: { identity?: ViewerIdentity }) {
  if (!identity) return <LocalViewer />
  return <div className="cete_viewer" title={identity.name}>
    <Portrait key={identity.avatarUrl} url={identity.avatarUrl} name={identity.name ?? ''} />
    <span className="cete_viewer_text"><b>{identity.name || t("我")}</b><small>{identity.source}</small></span>
  </div>
}
