import { useEffect, useRef, useState } from 'react'
import type { PublicBotRecord } from '../shared/types.ts'
import { BotAvatar } from './avatars.tsx'
import { t } from './i18n.ts'
import { Icon } from './icons.tsx'

export function isWindowsNonSystemDrive(path: string): boolean {
  return /^[d-z]:[\\/]/i.test(path.trim())
}

export function appendWorkspacePaths(
  cwd: string,
  extraCwds: readonly string[],
  rawInput: string,
): { cwd: string; extraCwds: string[] } {
  const incoming = rawInput.split(/\r?\n/).map(s => s.trim()).filter(Boolean)
  if (incoming.length === 0) return { cwd, extraCwds: [...extraCwds] }
  let nextCwd = cwd.trim()
  const nextExtra = [...extraCwds]
  const seen = new Set<string>([nextCwd, ...nextExtra].filter(Boolean).map(p => p.toLowerCase()))
  for (const item of incoming) {
    const key = item.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    if (!nextCwd) nextCwd = item
    else nextExtra.push(item)
  }
  return { cwd: nextCwd, extraCwds: nextExtra }
}

export interface WorkspaceFoldersFieldProps {
  label?: string
  hint?: string
  cwd: string
  extraCwds: string[]
  draft: string
  onDraftChange: (value: string) => void
  onChange: (nextCwd: string, nextExtraCwds: string[]) => void
  inheritedRooms?: readonly PublicBotRecord[]
  compact?: boolean
}

export function WorkspaceFoldersField({
  label,
  hint,
  cwd,
  extraCwds,
  draft,
  onDraftChange,
  onChange,
  inheritedRooms = [],
  compact = false,
}: WorkspaceFoldersFieldProps) {
  const [adding, setAdding] = useState(false)
  const inputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (adding) inputRef.current?.focus()
  }, [adding])

  const commitDraft = () => {
    const trimmed = draft.trim()
    if (!trimmed) {
      setAdding(false)
      return
    }
    const next = appendWorkspacePaths(cwd, extraCwds, trimmed)
    onChange(next.cwd, next.extraCwds)
    onDraftChange('')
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
                <span className="cete_folder_primary_chip">{t("主目录")}</span>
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
          {adding ? (
            <div className="cete_folders_add_row">
              <input
                ref={inputRef}
                className="cete_input"
                value={draft}
                onChange={e => onDraftChange(e.target.value)}
                placeholder={t("输入绝对路径或 ~/...，按回车添加")}
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    commitDraft()
                  } else if (e.key === 'Escape') {
                    e.preventDefault()
                    onDraftChange('')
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
                onClick={() => { onDraftChange(''); setAdding(false) }}
              >
                <Icon name="x" size={14} />
              </button>
            </div>
          ) : (
            <button type="button" className="cete_folders_add_btn" onClick={() => setAdding(true)}>
              <Icon name="plus" size={14} />
              <span>{t("添加工作目录")}</span>
            </button>
          )}
        </div>
      </div>
      {hint ? <span className="cete_hint">{hint}</span> : null}
    </div>
  )
}
