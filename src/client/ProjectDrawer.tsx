import { t } from './i18n.ts'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import type { PublicBotRecord, WorkspaceFilesSnapshot } from '../shared/types.ts'
import { ceteApi } from './api.ts'
import { BotAvatar } from './avatars.tsx'
import { copyText } from './chatParts.tsx'
import { Icon } from './icons.tsx'

function formatSize(bytes?: number): string {
  if (bytes === undefined) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function ProjectDrawer({
  room,
  members,
  onSaved,
  onEditRoom,
  onMention,
  onOpenBot,
  onClose,
}: {
  room: PublicBotRecord
  members: readonly PublicBotRecord[]
  onSaved: (updated: PublicBotRecord) => void
  onEditRoom: () => void
  onMention: (name: string) => void
  onOpenBot: (id: string) => void
  onClose: () => void
}) {
  const [memory, setMemory] = useState(room.channelMemory ?? '')
  const [saving, setSaving] = useState(false)
  const [saveNotice, setSaveNotice] = useState('')
  const [workspace, setWorkspace] = useState<WorkspaceFilesSnapshot | null>(null)
  const [loadingFiles, setLoadingFiles] = useState(false)
  const [copiedPath, setCopiedPath] = useState(false)
  const [editingCwd, setEditingCwd] = useState(false)
  const [cwdDraft, setCwdDraft] = useState(room.cwd ?? '')
  const [extraCwdsDraft, setExtraCwdsDraft] = useState((room.extraCwds ?? []).join('\n'))
  const [activeDirIdx, setActiveDirIdx] = useState(0)
  const [savingCwd, setSavingCwd] = useState(false)
  const [cwdError, setCwdError] = useState('')
  const extraCwdsKey = (room.extraCwds ?? []).join('\n')

  useEffect(() => {
    setMemory(room.channelMemory ?? '')
  }, [room.id, room.channelMemory])

  useEffect(() => {
    setCwdDraft(room.cwd ?? '')
    setExtraCwdsDraft(extraCwdsKey)
    setActiveDirIdx(0)
    setEditingCwd(false)
    setCwdError('')
  }, [room.id, room.cwd, extraCwdsKey])

  useEffect(() => {
    setSaveNotice('')
  }, [room.id])

  const filesRequest = useRef<AbortController | null>(null)
  const loadFiles = useCallback(async () => {
    filesRequest.current?.abort()
    const request = new AbortController()
    filesRequest.current = request
    setLoadingFiles(true)
    try {
      const snapshot = await ceteApi.listWorkspaceFiles(room.id, request.signal)
      if (!request.signal.aborted) setWorkspace(snapshot)
    } catch {
      if (!request.signal.aborted) setWorkspace(null)
    } finally {
      if (!request.signal.aborted) setLoadingFiles(false)
    }
  }, [room.id])

  useEffect(() => {
    setWorkspace(null)
    void loadFiles()
    return () => filesRequest.current?.abort()
  }, [loadFiles, room.cwd, extraCwdsKey])

  const handleSaveMemory = async () => {
    setSaving(true)
    setSaveNotice('')
    try {
      const updated = await ceteApi.saveBot({
        id: room.id,
        name: room.name,
        kind: 'room',
        channelMemory: memory,
      })
      onSaved(updated)
      setSaveNotice(t("已保存，本频道所有成员可见"))
      setTimeout(() => setSaveNotice(''), 2500)
    } catch (err) {
      setSaveNotice(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  const handleSaveCwd = async (e: React.FormEvent) => {
    e.preventDefault()
    setSavingCwd(true)
    setCwdError('')
    try {
      const updated = await ceteApi.saveBot({
        id: room.id,
        name: room.name,
        kind: 'room',
        cwd: cwdDraft.trim(),
        extraCwds: extraCwdsDraft.split(/\r?\n/).map(s => s.trim()).filter(Boolean),
      })
      onSaved(updated)
      setEditingCwd(false)
    } catch (err) {
      setCwdError(err instanceof Error ? err.message : String(err))
    } finally {
      setSavingCwd(false)
    }
  }

  const dirty = memory.trim() !== (room.channelMemory ?? '').trim()
  const workspaceDirs = workspace
    ? [
        {
          workspaceDir: workspace.workspaceDir,
          isCustomCwd: workspace.isCustomCwd,
          isPrimary: true,
          exists: workspace.exists,
          status: workspace.status,
          files: workspace.files,
        },
        ...(workspace.extraDirs ?? []),
      ]
    : []
  const activeDir = workspaceDirs[activeDirIdx] ?? workspaceDirs[0]
  const dirBaseName = (dir: string) => dir.replace(/[/\\]+$/, '').split(/[/\\]/).pop() || dir

  return (
    <aside className="cete_proj_drawer" aria-label={t("群聊面板")}>
      <div className="cete_proj_drawer_head">
        <span className="cete_proj_drawer_title">{t("群聊面板")}</span>
        <div className="cete_proj_drawer_head_acts">
          <button type="button" className="cete_icon_btn" onClick={onClose} aria-label={t("关闭群聊面板")}>
            <Icon name="close" size={14} />
          </button>
        </div>
      </div>

      <div className="cete_proj_drawer_body">
        <section className="cete_proj_drawer_sec">
          <div className="cete_proj_drawer_sec_head">
            <span>{t("群备忘（群聊共享记忆）")}</span>
          </div>
          <p className="cete_hint">{t("记录群聊目标、约定或已确认结论，本群每位成员回复时都会自动参考。")}</p>
          <textarea
            className="cete_textarea"
            style={{ minHeight: 96 }}
            value={memory}
            onChange={e => setMemory(e.target.value)}
            placeholder={t("例如：目标、背景资料、技术栈、输出规范或已拍板的决策…")}
            maxLength={8000}
          />
          <div className="cete_proj_drawer_row">
            <span className="cete_hint">{saveNotice}</span>
            <button
              type="button"
              className="cete_btn cete_btn_primary"
              disabled={saving || !dirty}
              onClick={() => void handleSaveMemory()}
            >
              {saving ? t("保存中…") : t("保存备忘")}
            </button>
          </div>
        </section>

        <section className="cete_proj_drawer_sec">
          <div className="cete_proj_drawer_sec_head">
            <span>{t("共享工作区")}</span>
            <div className="cete_proj_drawer_sec_acts">
              <button
                type="button"
                className="cete_proj_btn"
                onClick={() => { setEditingCwd(v => !v); setCwdError('') }}
              >
                {editingCwd ? t("取消") : (workspace?.isCustomCwd ? t("更换目录") : t("绑定目录"))}
              </button>
              {activeDir?.workspaceDir ? (
                <button
                  type="button"
                  className="cete_proj_btn"
                  onClick={() => {
                    void copyText(activeDir.workspaceDir).then(ok => {
                      if (!ok) return
                      setCopiedPath(true)
                      setTimeout(() => setCopiedPath(false), 1500)
                    })
                  }}
                >
                  {copiedPath ? t("已复制") : t("复制路径")}
                </button>
              ) : null}
              <button type="button" className="cete_proj_btn" disabled={loadingFiles} onClick={() => void loadFiles()}>
                {loadingFiles ? '…' : t("刷新")}
              </button>
            </div>
          </div>
          {editingCwd ? (
            <form className="cete_proj_cwd_form" onSubmit={handleSaveCwd}>
              <input
                className="cete_input"
                value={cwdDraft}
                onChange={e => setCwdDraft(e.target.value)}
                placeholder={t("主目录，例如 ~/work/dsh-yanfield（留空恢复托管目录）")}
                autoFocus
              />
              <textarea
                className="cete_textarea"
                style={{ minHeight: 60 }}
                value={extraCwdsDraft}
                onChange={e => setExtraCwdsDraft(e.target.value)}
                placeholder={t("附加目录（可选，每行一个绝对路径或 ~/...）")}
              />
              {cwdError ? <div className="cete_modal_error">{cwdError}</div> : null}
              <div className="cete_proj_drawer_row">
                <span className="cete_hint">{t("附加目录会同步注册到 DSH 权限，终端与最终执行仍由 DSH 控制")}</span>
                <button type="submit" className="cete_btn cete_btn_primary" disabled={savingCwd}>
                  {savingCwd ? t("保存中…") : t("保存目录")}
                </button>
              </div>
            </form>
          ) : null}
          {activeDir ? (
            <>
              {workspaceDirs.length > 1 ? (
                <div className="cete_proj_dir_tabs" role="tablist" aria-label={t("工作目录切换")}>
                  {workspaceDirs.map((dir, idx) => (
                    <button
                      key={dir.workspaceDir}
                      type="button"
                      role="tab"
                      aria-selected={idx === activeDirIdx}
                      className="cete_proj_dir_tab"
                      data-active={idx === activeDirIdx ? 'true' : undefined}
                      title={dir.workspaceDir}
                      onClick={() => setActiveDirIdx(idx)}
                    >
                      {dir.isPrimary ? t("主") : `+${idx}`} · {dirBaseName(dir.workspaceDir)}
                    </button>
                  ))}
                </div>
              ) : null}
              <div className="cete_proj_drawer_path" title={activeDir.workspaceDir}>
                <span className="cete_chip">
                  {activeDir.isPrimary
                    ? (activeDir.isCustomCwd ? t("主目录") : t("托管目录"))
                    : t("附加目录")}
                </span>
                <code>{activeDir.workspaceDir}</code>
              </div>
              {activeDir.status === 'missing' || (!activeDir.status && !activeDir.exists) ? (
                <div className="cete_hint">
                  {!activeDir.isCustomCwd
                    ? t("首次执行 Agent 任务时将自动创建工作目录。")
                    : t("目录不存在，请检查路径是否正确。")}
                </div>
              ) : activeDir.status === 'symlink' ? (
                <div className="cete_hint">{t("附加目录包含符号链接，已跳过。请改用实际目录路径。")}</div>
              ) : activeDir.status === 'not_dir' ? (
                <div className="cete_hint">{t("指定路径不是文件夹，请填写目录路径。")}</div>
              ) : activeDir.status === 'unreadable' ? (
                <div className="cete_hint">{t("无法读取目录，请检查当前进程的访问权限。")}</div>
              ) : activeDir.files.length === 0 ? (
                <div className="cete_hint">{t("目录中还没有文件。Agent 成员在此频道创建或修改的文件会显示在这里。")}</div>
              ) : (
                <ul className="cete_proj_file_list">
                  {activeDir.files.map(f => (
                    <li key={f.name} className="cete_proj_file_item">
                      <span className="cete_proj_file_name" title={f.name}>
                        {f.kind === 'dir' ? '📁' : '📄'} {f.name}
                      </span>
                      {f.size !== undefined ? <span className="cete_proj_file_size">{formatSize(f.size)}</span> : null}
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : (
            <div className="cete_hint">{loadingFiles ? t("正在读取目录…") : t("未能读取工作区目录。")}</div>
          )}
        </section>

        <section className="cete_proj_drawer_sec">
          <div className="cete_proj_drawer_sec_head">
            <span>{t("群成员")} · {members.length}</span>
            <button type="button" className="cete_proj_btn" onClick={onEditRoom}>{t("增减成员")}</button>
          </div>
          <div className="cete_proj_member_list">
            {members.map(m => (
              <div key={m.id} className="cete_roster_pop_row">
                <BotAvatar
                  preset={m.avatarPreset}
                  seed={m.id}
                  color={m.avatarColor}
                  letter={m.avatarEmoji || m.name.slice(0, 1)}
                  size={24}
                  animate
                />
                <div className="cete_roster_pop_info">
                  <div className="cete_roster_pop_name">
                    <span>{m.name}</span>
                    {m.mode === 'agent' ? <span className="cete_chip" data-tone="agent">Agent</span> : null}
                  </div>
                  <div className="cete_roster_pop_desc">{m.description || t("群成员")}</div>
                </div>
                <div className="cete_roster_pop_acts">
                  <button type="button" className="cete_mini_btn" title={`在频道里 @${m.name}`} onClick={() => onMention(m.name)}>@</button>
                  <button type="button" className="cete_mini_btn" title={`私信 ${m.name}`} onClick={() => onOpenBot(m.id)}>
                    <Icon name="mail" size={12} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </aside>
  )
}
