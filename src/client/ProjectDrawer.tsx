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
  const [savingCwd, setSavingCwd] = useState(false)
  const [cwdError, setCwdError] = useState('')

  useEffect(() => {
    setMemory(room.channelMemory ?? '')
  }, [room.id, room.channelMemory])

  useEffect(() => {
    setCwdDraft(room.cwd ?? '')
    setEditingCwd(false)
    setCwdError('')
  }, [room.id, room.cwd])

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
  }, [loadFiles, room.cwd])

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
              {workspace?.workspaceDir ? (
                <button
                  type="button"
                  className="cete_proj_btn"
                  onClick={() => {
                    void copyText(workspace.workspaceDir).then(ok => {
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
                placeholder={t("例如 ~/work/dsh-yanfield（留空恢复托管目录）")}
                autoFocus
              />
              {cwdError ? <div className="cete_modal_error">{cwdError}</div> : null}
              <div className="cete_proj_drawer_row">
                <span className="cete_hint">{t("频道内所有 Agent 成员共用此目录")}</span>
                <button type="submit" className="cete_btn cete_btn_primary" disabled={savingCwd}>
                  {savingCwd ? t("保存中…") : t("保存目录")}
                </button>
              </div>
            </form>
          ) : null}
          {workspace ? (
            <>
              <div className="cete_proj_drawer_path" title={workspace.workspaceDir}>
                <span className="cete_chip">{workspace.isCustomCwd ? t("绑定目录") : t("托管目录")}</span>
                <code>{workspace.workspaceDir}</code>
              </div>
              {!workspace.exists || workspace.files.length === 0 ? (
                <div className="cete_hint">{t("目录中还没有文件。Agent 成员在此频道创建或修改的文件会显示在这里。")}</div>
              ) : (
                <ul className="cete_proj_file_list">
                  {workspace.files.map(f => (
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
                  animate={false}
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
