import { t } from './i18n.ts'
import { OpenFile } from './WorkspaceLink.tsx'
import { isPreviewName } from '../shared/workspacePreview.ts'
import React, { useContext, useCallback, useEffect, useRef, useState } from 'react'
import type { AgentPermissionPreset, WorkspaceHost, PublicBotRecord, WorkspaceFilesSnapshot } from '../shared/types.ts'
import { ceteApi } from './api.ts'
import { BotAvatar } from './avatars.tsx'
import { copyText } from './chatParts.tsx'
import { Icon } from './icons.tsx'
import type { ConversationTasks } from './BackgroundTasks.tsx'
import { RoomTasks } from './RoomTasks.tsx'
import { RoomFlow, RoomResults } from './RoomWork.tsx'
import type { PatrolIssue, CollabTaskRecord } from '../shared/types.ts'
import { WorkspaceFoldersField, initialWriteCwds, readWorkspaceFolders } from './WorkspaceFoldersField.tsx'

function formatSize(bytes?: number): string {
  if (bytes === undefined) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function memberPermMeta(preset?: AgentPermissionPreset): { label: string; tone: 'muted' | 'warn' | 'ok' | 'err' } {
  if (preset === 'read-only') return { label: t("仅查看"), tone: 'muted' }
  if (preset === 'workspace-write') return { label: t("工作区"), tone: 'warn' }
  if (preset === 'auto') return { label: t("自动审批"), tone: 'ok' }
  if (preset === 'danger-full-access') return { label: t("完全访问"), tone: 'err' }
  return { label: t("默认权限"), tone: 'muted' }
}

export function ProjectDrawer({
  focus, onJump,
  taskState,
  workspaceHost,
  room,
  members,
  onSaved,
  onEditRoom,
  onEditMemory,
  onEditMemberPermissions,
  onMention,
  onOpenBot,
  onClose,
}: {
  taskState: ConversationTasks
  focus?: PatrolIssue
  onJump: (task: CollabTaskRecord) => void
  workspaceHost?: WorkspaceHost
  room: PublicBotRecord
  members: readonly PublicBotRecord[]
  onSaved: (updated: PublicBotRecord) => void
  onEditRoom: () => void
  onEditMemory: () => void
  onEditMemberPermissions?: (member: PublicBotRecord) => void
  onMention: (name: string) => void
  onOpenBot: (id: string) => void
  onClose: () => void
}) {
  const [memory, setMemory] = useState(room.channelMemory ?? '')
  const [tab, setTab] = useState<'overview' | 'flow' | 'results'>('overview')
  const [target, setTarget] = useState<string>()
  useEffect(() => {
    if (focus?.conversationId === room.id) {
      setTarget(focus.taskId)
      setTab('flow')
    } else {
      setTarget(undefined)
    }
  }, [focus, room.id])
  const [saving, setSaving] = useState(false)
  const [saveNotice, setSaveNotice] = useState('')
  const openFile = useContext(OpenFile)
  const [workspace, setWorkspace] = useState<WorkspaceFilesSnapshot | null>(null)
  const [loadingFiles, setLoadingFiles] = useState(false)
  const [copyNotice, setCopyNotice] = useState<{ path: string; ok: boolean }>()
  useEffect(() => {
    if (!copyNotice) return
    const timer = setTimeout(() => setCopyNotice(undefined), 1500)
    return () => clearTimeout(timer)
  }, [copyNotice])
  const [folders, setFolders] = useState<{ cwd: string; extraCwds: string[]; writeCwds: string[] } | null>(null)
  const [activeDirIdx, setActiveDirIdx] = useState(0)
  const [savingCwd, setSavingCwd] = useState(false)
  const [cwdError, setCwdError] = useState('')
  const extraCwdsKey = (room.extraCwds ?? []).join('\n')
  const writeCwdsKey = initialWriteCwds(room).join('\n')

  useEffect(() => {
    setMemory(room.channelMemory ?? '')
  }, [room.id, room.channelMemory])

  useEffect(() => {
    setActiveDirIdx(0)
    setFolders(null)
    setCwdError('')
  }, [room.id, room.cwd, extraCwdsKey, writeCwdsKey])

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

  const dirty = memory.trim() !== (room.channelMemory ?? '').trim()

  const handleSaveMemory = async () => {
    if (saving || !dirty) return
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

  const handleSaveCwd = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (!folders || savingCwd) return
    setSavingCwd(true)
    setCwdError('')
    try {
      const updated = await ceteApi.saveBot({
        id: room.id,
        name: room.name,
        kind: 'room',
        ...readWorkspaceFolders(e.currentTarget, folders.cwd, folders.extraCwds),
        ...(window.ceteDesktop && { workspaceWriteCwds: folders.writeCwds }),
      })
      onSaved(updated)
      setFolders(null)
    } catch (err) {
      setCwdError(err instanceof Error ? err.message : String(err))
    } finally {
      setSavingCwd(false)
    }
  }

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
    <aside className="cete_proj_drawer" aria-label={t("群聊面板")} data-view={tab}>
      <div className="cete_proj_drawer_head">
        <span className="cete_proj_drawer_title">{t("群聊面板")}</span>
        <div className="cete_proj_drawer_head_acts">
          <button type="button" className="cete_icon_btn" onClick={onClose} aria-label={t("关闭群聊面板")}>
            <Icon name="close" size={14} />
          </button>
        </div>
      </div>

      <div className="cete_panel_tabs" role="group" aria-label={t("群聊视图")}>
        {(['overview', 'flow', 'results'] as const).map(view =>
          <button key={view} type="button" aria-pressed={tab === view} onClick={() => setTab(view)}>
            <Icon name={view === 'overview' ? 'layers' : view === 'flow' ? 'relay' : 'file'} size={14} />
            {view === 'overview' ? t("概览") : view === 'flow' ? t("流程") : t("成果")}
          </button>)}
      </div>
      {tab !== 'overview' && <div className="cete_proj_drawer_body cete_work" key={tab}>
        {tab === 'flow' ? <RoomFlow key={room.id} id={room.id} state={taskState} target={target} setTarget={setTarget} onJump={onJump} />
          : <RoomResults key={room.id} id={room.id} state={taskState} onJump={onJump} onFlow={task => { setTarget(task.id); setTab('flow') }} />}
      </div>}
      <div className="cete_proj_drawer_body" style={tab === 'overview' ? undefined : { display: 'none' }}>
        <RoomTasks key={room.id} id={room.id} state={taskState} />
        <section className="cete_proj_drawer_sec">
          <div className="cete_proj_drawer_sec_head">
            <span className="cete_proj_memo_title">
              <span>{t("群备忘")}</span>
              {dirty ? (
                <span className="cete_proj_dirty_badge">
                  <span className="cete_proj_dirty_dot" />
                  {t("未保存")}
                </span>
              ) : null}
            </span>
            <button type="button" className="cete_proj_btn" onClick={onEditMemory}>{t("群聊记忆")}</button>
          </div>
          <p className="cete_hint">{t("记录群聊目标、约定或已确认结论，本群每位成员回复时都会自动参考。")}</p>
          <textarea
            className="cete_textarea"
            aria-label={t("群备忘")}
            aria-keyshortcuts="Control+s Meta+s"
            readOnly={saving}
            style={{ minHeight: 96 }}
            value={memory}
            onChange={e => { setSaveNotice(''); setMemory(e.target.value) }}
            onKeyDown={e => {
              if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
                e.preventDefault()
                void handleSaveMemory()
              }
            }}
            placeholder={t("例如：目标、背景资料、技术栈、输出规范或已拍板的决策…")}
            maxLength={8000}
          />
          <div className="cete_proj_drawer_row">
            <span className="cete_hint" role="status">{saveNotice}</span>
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
                disabled={savingCwd}
                onClick={() => {
                  setCwdError('')
                  setFolders(folders ? null : { cwd: room.cwd ?? '', extraCwds: room.extraCwds ?? [], writeCwds: initialWriteCwds(room) })
                }}
              >
                {folders ? t("取消") : (workspace?.isCustomCwd ? t("更换目录") : t("绑定目录"))}
              </button>
              {activeDir?.workspaceDir ? (
                <button
                  type="button"
                  className="cete_proj_btn"
                  aria-live="polite"
                  onClick={() => void copyText(activeDir.workspaceDir).then(ok => setCopyNotice({ path: activeDir.workspaceDir, ok }))}
                >
                  {copyNotice?.path === activeDir.workspaceDir ? copyNotice.ok ? t("已复制") : t("复制失败") : t("复制路径")}
                </button>
              ) : null}
              <button type="button" className="cete_proj_btn" disabled={loadingFiles} onClick={() => void loadFiles()}>
                {loadingFiles ? '…' : t("刷新")}
              </button>
            </div>
          </div>
          {folders ? (
            <form className="cete_proj_cwd_form" onSubmit={handleSaveCwd}>
              <WorkspaceFoldersField
                compact
                host={workspaceHost}
                {...folders}
                onChange={(cwd, extraCwds, writeCwds) => setFolders({ cwd, extraCwds, writeCwds })}
              />
              {cwdError ? <div className="cete_modal_error">{cwdError}</div> : null}
              <div className="cete_proj_drawer_row">
                <span className="cete_hint">{window.ceteDesktop ? t("频道中的 Agent 共用这个工作区。") : t("附加目录会同步注册到 DSH 权限，终端与最终执行仍由 DSH 控制")}</span>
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
                      tabIndex={idx === activeDirIdx ? 0 : -1}
                      onKeyDown={event => {
                        const last = workspaceDirs.length - 1
                        const destinations: Record<string, number> = {
                          ArrowLeft: idx ? idx - 1 : last, ArrowRight: idx === last ? 0 : idx + 1, Home: 0, End: last,
                        }
                        const next = destinations[event.key]
                        if (typeof next !== 'number') return
                        event.preventDefault()
                        event.currentTarget.parentElement?.querySelectorAll('button')[next]?.focus()
                        setActiveDirIdx(next)
                      }}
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
                  {activeDir.files.map(f => {
                    const previewable = activeDir.isPrimary && f.kind === 'file' && isPreviewName(f.name)
                      && f.size !== undefined && f.size <= 256 * 1024
                    const label = <>
                        <span className="cete_proj_file_ico" data-dir={f.kind === 'dir' || undefined}>
                          <Icon name={f.kind === 'dir' ? 'folder' : 'file'} size={13} />
                        </span>
                        <span>{f.name}</span>
                    </>
                    return <li key={f.name} className="cete_proj_file_item">
                      {previewable ? <button type="button" className="cete_proj_file_name" title={f.name}
                        onClick={e => openFile({ room: room.id, file: f.name, trigger: e.currentTarget })}>{label}</button>
                        : <span className="cete_proj_file_name" title={f.name}>{label}</span>}
                      {f.size !== undefined ? <span className="cete_proj_file_size">{formatSize(f.size)}</span> : null}
                    </li>
                  })}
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
            {members.map(m => {
              const perm = m.mode === 'agent' ? memberPermMeta(m.permissionPreset) : null
              return (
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
                      {perm ? (
                        <button
                          type="button"
                          className="cete_perm_pill"
                          data-tone={perm.tone}
                          title={t("点击查看或调整 {name} 的执行权限", { name: m.name })}
                          onClick={() => onEditMemberPermissions?.(m)}
                        >
                          {perm.label}
                        </button>
                      ) : null}
                    </div>
                    <div className="cete_roster_pop_desc">{m.description || t("群成员")}</div>
                  </div>
                  <div className="cete_roster_pop_acts">
                    <button type="button" className="cete_mini_btn" title={t("点击在输入框 @{name}", { name: m.name })}
                      aria-label={t("点击在输入框 @{name}", { name: m.name })} onClick={() => onMention(m.name)}>@</button>
                    <button type="button" className="cete_mini_btn" title={t("私信 {name}", { name: m.name })} onClick={() => onOpenBot(m.id)}>
                      <Icon name="mail" size={12} />
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      </div>
    </aside>
  )
}
