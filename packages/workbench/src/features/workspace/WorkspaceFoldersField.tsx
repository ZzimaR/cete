import { initialWriteCwds } from '../agents/permissionOptions.ts'
import { Notice } from '../../components/ui/Notice.tsx'
import { useEffect, useRef, useState } from 'react'
import type { AgentPermissionPreset, PublicBotRecord } from '@cete/contracts/types.ts'
import { BotAvatar } from '../../components/avatars/avatars.tsx'
import { t } from '../../i18n/index.ts'
import { Icon } from '../../components/ui/icons.tsx'

const pendingPath = 'workspaceFolder'

function appendFolder(cwd: string, extraCwds: string[], raw: string, keepManagedPrimary = false) {
  // The host owns platform-specific path normalization and case folding.
  const path = raw.trim()
  if (!path || path === cwd || extraCwds.includes(path)) return { cwd, extraCwds }
  return cwd || keepManagedPrimary ? { cwd, extraCwds: [...extraCwds, path] } : { cwd: path, extraCwds }
}

// Include an uncommitted path only while its input is present in the submitted form.
export function readWorkspaceFolders(root: ParentNode, cwd: string, extraCwds: string[], keepManagedPrimary = false) {
  const input = root.querySelector(`input[name="${pendingPath}"]`)
  return appendFolder(cwd, extraCwds, input instanceof HTMLInputElement ? input.value : '', keepManagedPrimary)
}

export interface WorkspaceFoldersFieldProps {
  label?: string
  hint?: string
  cwd: string
  extraCwds: string[]
  onChange: (nextCwd: string, nextExtraCwds: string[], writeCwds: string[]) => void
  writeCwds?: string[]
  inheritedRooms?: readonly PublicBotRecord[]
  permission?: AgentPermissionPreset | ''
  compact?: boolean
  keepManagedPrimary?: boolean
}

export function WorkspaceFoldersField({
  label,
  hint,
  cwd,
  extraCwds,
  onChange: update,
  writeCwds = [],
  inheritedRooms = [],
  permission,
  compact = false,
  keepManagedPrimary = false,
}: WorkspaceFoldersFieldProps) {
  const onChange = (primary: string, extra: string[]) => {
    update(primary, extra, writeCwds.filter(path => path === primary || extra.includes(path)))
  }
  const grantControl = (path: string) => {
    const active = permission !== 'read-only' && writeCwds.includes(path)
    return <select className="cete_folder_policy" data-writable={active} value={active ? 'write' : 'read'}
      aria-label={t("Folder permissions · {path}", { path })} disabled={permission === 'read-only'}
      onChange={event => update(cwd, extraCwds, event.target.value === 'write'
        ? [...writeCwds, path] : writeCwds.filter(dir => dir !== path))}>
      <option value="read">{t("Read-only")}</option>
      <option value="write">{t("Allow edits")}</option>
    </select>
  }
  const [adding, setAdding] = useState(false)
  const [pickerFailed, setPickerFailed] = useState(false)
  const [picking, setPicking] = useState(false)
  const selectFolder = async () => {
    if (picking) return
    setPicking(true)
    setPickerFailed(false)
    try {
      const path = await window.ceteDesktop.chooseFolder()
      if (path) {
        const next = appendFolder(cwd, extraCwds, path, keepManagedPrimary)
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
    const next = appendFolder(cwd, extraCwds, inputRef.current?.value ?? '', keepManagedPrimary)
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
    const dirs = room.cwd ? [room.cwd, ...(room.extraCwds ?? [])] : [t("Cete managed directory")]
    return dirs.map((dir, i) => ({
      key: `${room.id}:${i}:${dir}`,
      room,
      dir,
      isDefault: !room.cwd && i === 0,
    }))
  })

  const showDefaultManaged = !cwd.trim()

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
                <span className="cete_chip">{t("Primary")}</span>
                {grantControl(cwd)}
                <button
                  type="button"
                  className="cete_icon_btn cete_icon_btn_xs"
                  aria-label={t("Remove folder")}
                  title={t("Remove")}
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
              <span className="cete_folder_path">{t("Cete managed directory")}</span>
              <span className="cete_folder_meta">
                <span className="cete_chip">{t("Default primary")}</span>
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
                  {t("Set primary")}
                </button>
                {grantControl(dir)}
                <button
                  type="button"
                  className="cete_icon_btn cete_icon_btn_xs"
                  aria-label={t("Remove folder")}
                  title={t("Remove")}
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
              title={t("From room \"{name}\": used automatically inside that room", { name: entry.room.name })}
            >
              <span className="cete_folder_icon"><Icon name="folder" size={15} /></span>
              <span className="cete_folder_path" title={entry.dir}>{entry.dir}</span>
              <span className="cete_folder_meta">
                <small>{permission !== 'read-only' &&
                  (entry.isDefault || initialWriteCwds(entry.room).includes(entry.dir)) ? t("Allow edits") : t("Read-only")}</small>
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
          {!adding && (
            <button type="button" className="cete_folders_add_btn" disabled={picking} onClick={() => void selectFolder()}>
              <Icon name="folder" size={14} />{cwd || keepManagedPrimary ? t("Add folder") : t("Choose folder")}
            </button>
          )}
          {adding ? (
            <div className="cete_folders_add_row">
              <input
                ref={inputRef}
                className="cete_input"
                name={pendingPath}
                placeholder={t("Enter an absolute path or ~/..., press Enter to add")}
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
                {t("Add")}
              </button>
              <button
                type="button"
                className="cete_icon_btn"
                aria-label={t("Cancel")}
                onClick={() => setAdding(false)}
              >
                <Icon name="x" size={14} />
              </button>
            </div>
          ) : (
            <button type="button" className="cete_folders_add_btn" disabled={picking} onClick={() => setAdding(true)}>
              <Icon name="plus" size={14} />
              <span>{t("Enter path")}</span>
            </button>
          )}
        </div>
      </div>
      {pickerFailed && <Notice tone="error">{t("Could not choose a working directory.")}</Notice>}
      <span className="cete_hint">
        {permission === 'read-only' ? t("This agent is read-only in every folder.")
          : t("New folders start read-only. Changing the primary folder preserves access. Nested folders follow their own settings.")}
      </span>
      {hint ? <span className="cete_hint">{hint}</span> : null}
    </div>
  )
}
