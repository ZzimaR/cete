import { Notice } from '../../components/ui/Notice.tsx'
import { useEffect, useRef, useState } from 'react'
import { showWindowsGrantHint, workspaceAdvice } from '@cete/contracts/permissionIssues.ts'
import type { AgentPermissionPreset, PublicBotRecord, WorkspaceHost } from '@cete/contracts/types.ts'
import { BotAvatar } from '../../components/avatars/avatars.tsx'
import { t } from '../../i18n/index.ts'
import { Icon } from '../../components/ui/icons.tsx'

const pendingPath = 'workspaceFolder'

function appendFolder(cwd: string, extraCwds: string[], raw: string) {
  // The host owns platform-specific path normalization and case folding.
  const path = raw.trim()
  if (!path || path === cwd || extraCwds.includes(path)) return { cwd, extraCwds }
  return cwd ? { cwd, extraCwds: [...extraCwds, path] } : { cwd: path, extraCwds }
}

// Include an uncommitted path only while its input is present in the submitted form.
export function readWorkspaceFolders(root: ParentNode, cwd: string, extraCwds: string[]) {
  const input = root.querySelector(`input[name="${pendingPath}"]`)
  return appendFolder(cwd, extraCwds, input instanceof HTMLInputElement ? input.value : '')
}

export function initialWriteCwds(record?: PublicBotRecord | null) {
  return record?.workspaceWriteCwds ?? (record?.cwd ? [record.cwd] : [])
}

export interface WorkspaceFoldersFieldProps {
  label?: string
  hint?: string
  cwd: string
  extraCwds: string[]
  onChange: (nextCwd: string, nextExtraCwds: string[], writeCwds: string[]) => void
  writeCwds?: string[]
  inheritedRooms?: readonly PublicBotRecord[]
  host?: WorkspaceHost
  permission?: AgentPermissionPreset | ''
  onSelectAuto?: () => void
  compact?: boolean
}

export function WorkspaceFoldersField({
  label,
  hint,
  cwd,
  extraCwds,
  onChange: update,
  writeCwds = [],
  inheritedRooms = [],
  host,
  permission,
  onSelectAuto,
  compact = false,
}: WorkspaceFoldersFieldProps) {
  const onChange = (primary: string, extra: string[]) => {
    update(primary, extra, writeCwds.filter(path => path === primary || extra.includes(path)))
  }
  const grantControl = (path: string) => {
    if (!window.ceteDesktop) return null
    const active = permission !== 'read-only' && writeCwds.includes(path)
    return <select className="cete_folder_policy" data-writable={active} value={active ? 'ask' : 'read'}
      aria-label={t("目录权限 · {path}", { path })} disabled={permission === 'read-only'}
      onChange={event => update(cwd, extraCwds, event.target.value === 'ask'
        ? [...writeCwds, path] : writeCwds.filter(dir => dir !== path))}>
      <option value="read">{t("只读")}</option>
      <option value="ask">{t("修改前确认")}</option>
    </select>
  }
  const [adding, setAdding] = useState(false)
  const [pickerFailed, setPickerFailed] = useState(false)
  const [picking, setPicking] = useState(false)
  const selectFolder = async () => {
    if (!window.ceteDesktop || picking) return
    setPicking(true)
    setPickerFailed(false)
    try {
      const path = await window.ceteDesktop.chooseFolder()
      if (path) {
        const next = appendFolder(cwd, extraCwds, path)
        onChange(next.cwd, next.extraCwds)
      }
    } catch {
      setPickerFailed(true)
    } finally { setPicking(false) }
  }
  const inputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (adding) inputRef.current?.focus()
  }, [adding])

  const commitDraft = () => {
    const next = appendFolder(cwd, extraCwds, inputRef.current?.value ?? '')
    onChange(next.cwd, next.extraCwds)
    setAdding(false)
  }

  const removePrimary = () => {
    if (extraCwds.length > 0) {
      onChange(extraCwds[0]!, extraCwds.slice(1))
    } else {
      onChange('', [])
    }
  }

  const promoteExtra = (index: number) => {
    const target = extraCwds[index]
    if (!target) return
    const rest = extraCwds.filter((_, i) => i !== index)
    onChange(target, cwd.trim() ? [cwd.trim(), ...rest] : rest)
  }

  const removeExtra = (index: number) => {
    onChange(cwd, extraCwds.filter((_, i) => i !== index))
  }

  const inheritedEntries = inheritedRooms.flatMap(room => {
    const dirs = room.cwd ? [room.cwd, ...(room.extraCwds ?? [])] : [t("Cete 托管目录")]
    return dirs.map((dir, i) => ({
      key: `${room.id}:${i}:${dir}`,
      room,
      dir,
      isDefault: !room.cwd && i === 0,
    }))
  })

  const showDefaultManaged = !cwd.trim()
  const paths = [cwd.trim(), ...extraCwds, ...inheritedEntries.filter(e => !e.isDefault).map(e => e.dir)].filter(Boolean)
  const expand = host && showWindowsGrantHint(host, paths, permission)
  const help = !window.ceteDesktop && host && workspaceAdvice.get(host.platform)

  return (
    <div className="cete_field">
      {label ? <span className="cete_label">{label}</span> : null}
      <div className={`cete_folders_box${compact ? ' cete_folders_compact' : ''}`}>
        <div className="cete_folders_list">
          {cwd.trim() ? (
            <div className="cete_folder_row">
              <span className="cete_folder_icon"><Icon name="folder" size={15} /></span>
              <span className="cete_folder_path" title={cwd.trim()}>{cwd.trim()}</span>
              <span className="cete_folder_meta">
                <span className="cete_chip">{t("主目录")}</span>
                {grantControl(cwd)}
                <button
                  type="button"
                  className="cete_icon_btn cete_icon_btn_xs"
                  aria-label={t("移除工作目录")}
                  title={t("移除")}
                  onClick={removePrimary}
                >
                  <Icon name="x" size={13} />
                </button>
              </span>
            </div>
          ) : null}

          {showDefaultManaged ? (
            <div className="cete_folder_row" data-muted="true">
              <span className="cete_folder_icon"><Icon name="folder" size={15} /></span>
              <span className="cete_folder_path">{t("Cete 托管目录")}</span>
              <span className="cete_folder_meta">
                <span className="cete_chip">{t("默认主目录")}</span>
              </span>
            </div>
          ) : null}

          {extraCwds.map((dir, idx) => (
            <div key={`${dir}:${idx}`} className="cete_folder_row">
              <span className="cete_folder_icon"><Icon name="folder" size={15} /></span>
              <span className="cete_folder_path" title={dir}>{dir}</span>
              <span className="cete_folder_meta">
                <button
                  type="button"
                  className="cete_folder_promote"
                  onClick={() => promoteExtra(idx)}
                >
                  {t("设为主目录")}
                </button>
                {grantControl(dir)}
                <button
                  type="button"
                  className="cete_icon_btn cete_icon_btn_xs"
                  aria-label={t("移除工作目录")}
                  title={t("移除")}
                  onClick={() => removeExtra(idx)}
                >
                  <Icon name="x" size={13} />
                </button>
              </span>
            </div>
          ))}

          {inheritedEntries.map(entry => (
            <div
              key={entry.key}
              className="cete_folder_row"
              data-inherited="true"
              data-muted={entry.isDefault ? 'true' : undefined}
              title={t("来自群聊「{name}」：在群内发言时自动使用该目录", { name: entry.room.name })}
            >
              <span className="cete_folder_icon"><Icon name="folder" size={15} /></span>
              <span className="cete_folder_path" title={entry.dir}>{entry.dir}</span>
              <span className="cete_folder_meta">
                {window.ceteDesktop && <small>{permission !== 'read-only' &&
                  (entry.isDefault || initialWriteCwds(entry.room).includes(entry.dir)) ? t("修改前确认") : t("只读")}</small>}
                <span className="cete_folder_room_chip">
                  <BotAvatar
                    preset={entry.room.avatarPreset}
                    seed={entry.room.id}
                    color={entry.room.avatarColor}
                    letter={entry.room.avatarEmoji}
                    size={16}
                  />
                  <span>{entry.room.name}</span>
                </span>
              </span>
            </div>
          ))}
        </div>

        <div className="cete_folders_footer">
          {window.ceteDesktop && !adding && (
            <button type="button" className="cete_folders_add_btn" disabled={picking} onClick={() => void selectFolder()}>
              <Icon name="folder" size={14} />{cwd ? t("添加工作目录") : t("选择目录")}
            </button>
          )}
          {adding ? (
            <div className="cete_folders_add_row">
              <input
                ref={inputRef}
                className="cete_input"
                name={pendingPath}
                placeholder={t("输入绝对路径或 ~/...，按回车添加")}
                onKeyDown={e => {
                  if (e.nativeEvent.isComposing) return
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    commitDraft()
                  } else if (e.key === 'Escape') {
                    e.preventDefault()
                    e.stopPropagation()
                    setAdding(false)
                  }
                }}
              />
              <button type="button" className="cete_btn cete_btn_primary" onClick={commitDraft}>
                {t("添加")}
              </button>
              <button
                type="button"
                className="cete_icon_btn"
                aria-label={t("取消")}
                onClick={() => setAdding(false)}
              >
                <Icon name="x" size={14} />
              </button>
            </div>
          ) : (
            <button type="button" className="cete_folders_add_btn" disabled={picking} onClick={() => setAdding(true)}>
              <Icon name="plus" size={14} />
              <span>{window.ceteDesktop ? t("输入路径") : t("添加工作目录")}</span>
            </button>
          )}
        </div>
      </div>
      {pickerFailed && <Notice tone="error">{t("无法选择工作目录。")}</Notice>}
      {window.ceteDesktop && <span className="cete_hint">
        {permission === 'read-only' ? t("智能体为只读，所有目录都禁止修改。")
          : t("新添加的目录默认只读。设为主目录不会改变权限，子目录遵循各自的设置。")}
      </span>}
      {hint ? <span className="cete_hint">{hint}</span> : null}
      {paths.length && help ? (
        <details className="cete_folder_help cete_hint" open={expand} key={expand ? 'grant' : 'help'}>
          <summary>{expand ? t("Windows 非系统盘权限提示") : t("工作目录权限说明")}</summary>
          <div>{t(help)}</div>
          {expand && permission === undefined ? <div>{t("群内成员可能受影响。可在群聊面板点击成员的权限标签查看设置。")}</div> : null}
          {expand && onSelectAuto ? (
            <>
              <div>{t("自动审批使用完全访问沙箱，保存后影响该智能体的私聊和所有群聊，仍受系统权限限制。")}</div>
              <button type="button" className="cete_btn" onClick={onSelectAuto}>{t("切换为自动审批")}</button>
            </>
          ) : null}
        </details>
      ) : null}
    </div>
  )
}
