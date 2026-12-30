import { useEffect, useId, useRef, useState } from 'react'
import { PhotoEditor, PhotoInput } from '../../components/avatars/PhotoEditor.tsx'
import { PORTRAITS, portraitFor, type Portrait } from '../../components/avatars/portraits.ts'
import { closePopover, Popover } from '../../components/ui/Popover.tsx'
import { t } from '../../i18n/index.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { shortcutKeys } from '../../components/ui/shortcuts.ts'
import { updatePreferences, useWorkbenchPreferences } from '../../preferences/workbenchPreferences.ts'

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

/** One pixel of air on each side and two above keep the face inside the circle. */
function PortraitArt({ portrait }: { portrait: Portrait }) {
  return <svg viewBox="-1 -2 18 18" shapeRendering="crispEdges" style={{ background: portrait.background }}>
    {portrait.sprite.flatMap((row, y) => Array.from(row.matchAll(/([^.])\1*/g), run =>
      <path key={`${run.index}-${y}`} fill={portrait.palette[run[1]!]} d={`M${run.index} ${y}h${run[0].length}v1h-${run[0].length}z`} />))}
  </svg>
}

/** A photo of the user's own stays in this browser as a small data URL. */
const isOwnPhoto = (portrait: string) => portrait.startsWith('data:image/')

/** The user's photo, the account's picture, or one of the portraits when there is none or it does not load. */
function ViewerAvatar({ portrait, url }: { portrait: string; url?: string }) {
  const [failed, setFailed] = useState('')
  const source = isOwnPhoto(portrait) ? portrait : url
  return <span className="cete_viewer_avatar" aria-hidden="true">
    {source && source !== failed
      ? <img src={source} alt="" referrerPolicy="no-referrer" onError={() => setFailed(source)} />
      : <PortraitArt portrait={portraitFor(portrait)} />}
  </span>
}

function PortraitPicker({ picked, url, onUpload }: { picked: string; url?: string; onUpload: () => void }) {
  const own = isOwnPhoto(picked)
  const options = [
    ...(own ? [{ id: picked, name: "照片" }] : []),
    ...(url ? [{ id: '', name: "账号头像" }] : []),
    ...PORTRAITS,
  ]
  const current = own || url && !picked ? picked : portraitFor(picked).id
  return <div className="cete_viewer_portraits" role="group" aria-label={t("我的头像")}>
    {options.map(option => <button key={option.id} type="button" title={t(option.name)} aria-label={t(option.name)}
      aria-pressed={option.id === current} onClick={() => updatePreferences({ portrait: option.id })}>
      <ViewerAvatar portrait={option.id} url={option.id ? undefined : url} />
    </button>)}
    <button type="button" title={t("上传照片")} aria-label={t("上传照片")} onClick={onUpload}>
      <span className="cete_viewer_upload" aria-hidden="true"><Icon name="plus" size={16} /></span>
    </button>
  </div>
}

export function Viewer({ identity, warning, dark, onSettings, onCustomize, onToggleTheme, onUsage, onGuide }: {
  identity?: ViewerIdentity
  /** Shown under the name only while something needs attention, such as a missing model. */
  warning?: string
  dark: boolean
  onSettings: () => void
  onCustomize: () => void
  onToggleTheme: () => void
  onUsage: () => void
  onGuide: () => void
}) {
  const [nickname, setNickname] = useState(localName)
  const [draft, setDraft] = useState<string>()
  const [open, setOpen] = useState(false)
  const [file, setFile] = useState<File>()
  const input = useRef<HTMLInputElement>(null)
  const [temporary, setTemporary] = useState(false)
  const preferences = useWorkbenchPreferences()
  const url = identity?.avatarUrl
  const panel = useId()
  const name = (identity ? identity.name : nickname) || t("我")
  const close = () => closePopover(panel)
  useEffect(() => {
    const changed = (event: StorageEvent) => {
      if (event.key === nicknameKey || !event.key) setNickname(localName())
    }
    window.addEventListener('storage', changed)
    return () => window.removeEventListener('storage', changed)
  }, [])
  useEffect(() => { close() }, [identity])
  return <div className="cete_viewer_wrap">
    <button className="cete_viewer" type="button" aria-expanded={open} popoverTarget={panel}>
      <ViewerAvatar key={url} portrait={preferences.portrait} url={preferences.portrait ? undefined : url} />
      <span className="cete_viewer_copy">
        <bdi>{name}</bdi>
        {warning && <span className="cete_viewer_warning"><i aria-hidden="true" /><span>{warning}</span></span>}
      </span>
      <Icon name="chevronDown" size={14} />
    </button>
    <Popover id={panel} label={t("我的菜单")} side="above" fit className="cete_viewer_options" onChange={shown => {
      setOpen(shown)
      if (!shown) setDraft(undefined)
    }}>{() => <>
      <small>{identity?.source ?? (temporary || preferences.temporary ? t("仅本次有效") : t("本机资料"))}</small>
      <PortraitPicker picked={preferences.portrait} url={url} onUpload={() => input.current?.click()} />
      {!identity && (draft === undefined ? <button type="button" className="cete_menu_row" onClick={() => setDraft(nickname)}>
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
        close()
      }}>
        <input className="cete_input" autoFocus maxLength={32} aria-label={t("本机昵称")}
          placeholder={t("本机昵称")} value={draft} onChange={event => setDraft(event.target.value)} />
        <button type="submit" aria-label={t("保存昵称")}><Icon name="check" size={16} /></button>
      </form>)}
      <button type="button" className="cete_menu_row" onClick={() => { close(); onSettings() }}>
        <Icon name="settings" size={15} />{t("设置")}<kbd aria-hidden="true">{shortcutKeys('settings')}</kbd>
      </button>
      <button type="button" className="cete_menu_row" onClick={() => { close(); onCustomize() }}>
        <Icon name="sidebar" size={15} />{t("自定义侧栏")}
      </button>
      <button type="button" className="cete_menu_row" onClick={onToggleTheme}>
        <Icon name={dark ? 'sun' : 'moon'} size={15} />{dark ? t("切换到浅色") : t("切换到深色")}
      </button>
      <button type="button" className="cete_menu_row" onClick={() => { close(); onUsage() }}>
        <Icon name="chart" size={15} />{t("用量与预算")}
      </button>
      <button type="button" className="cete_menu_row" onClick={() => { close(); onGuide() }}>
        <Icon name="book" size={15} />{t("使用指南")}
      </button>
    </>}</Popover>
    <PhotoInput inputRef={input} onPick={setFile} />
    {file && <PhotoEditor file={file} size={128} onAnother={() => input.current?.click()} onClose={() => setFile(undefined)}
      onDone={portrait => { updatePreferences({ portrait }); setFile(undefined) }} />}
  </div>
}
