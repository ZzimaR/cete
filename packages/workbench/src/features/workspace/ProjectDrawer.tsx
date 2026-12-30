import { desktopPolicies } from '@cete/contracts/desktop.ts'
import type { SessionAccess } from '@cete/contracts/sessions/catalog.ts'
import { Notice } from '../../components/ui/Notice.tsx'
import type { RoomView } from './useInspector.ts'
import { displayBotDescription, displayRosterName, t } from '../../i18n/index.ts'
import React, { useEffect, useState } from 'react'
import {
  type AgentPermissionPreset, type PublicBotRecord,
  type WorkspaceFilesSnapshot, type TaskIssue, type CollabTaskRecord,
} from '@cete/contracts/types.ts'
import { ceteApi } from '../../api/index.ts'
import { BotAvatar } from '../../components/avatars/avatars.tsx'
import { copyText } from '../conversation/chatParts.tsx'
import { Icon } from '../../components/ui/icons.tsx'
import { FullAccessWarning } from '../agents/AccessFields.tsx'
import { effectiveMemberPermission, initialWriteCwds, permissionOptions, useStandingPolicy } from '../agents/permissionOptions.ts'
import type { ConversationTasks } from '../tasks/BackgroundTasks.tsx'
import { RoomTasks } from '../tasks/RoomTasks.tsx'
import { RoomFlow, RoomResults } from '../tasks/RoomWork.tsx'
import { WorkspaceFoldersField, readWorkspaceFolders } from './WorkspaceFoldersField.tsx'
import { folderProblem, workspaceDirs } from '../conversation/ConversationPanel.tsx'

export function ProjectDrawer({
  focus, onJump, sessionId, bound, session, onConfigureSession,
  taskState,
  room,
  members,
  onSaved,
  onEditRoom,
  onEditMemory,
  onEditMemberPermissions,
  onMention,
  onOpenBot,
  tab, setTab,
}: {
  sessionId?: string
  bound?: boolean
  session?: SessionAccess
  onConfigureSession?: (access: SessionAccess) => Promise<void>
  taskState: ConversationTasks
  focus?: Pick<TaskIssue, 'conversationId' | 'taskId'>
  onJump: (task: CollabTaskRecord) => void
  room: PublicBotRecord
  members: readonly PublicBotRecord[]
  onSaved: (updated: PublicBotRecord) => void
  onEditRoom: () => void
  onEditMemory: () => void
  onEditMemberPermissions?: (member: PublicBotRecord) => void
  onMention: (name: string) => void
  onOpenBot: (id: string) => void
  tab: RoomView
  setTab: (tab: RoomView) => void
}) {
  const [memory, setMemory] = useState(room.channelMemory ?? '')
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
  const [workspace, setWorkspace] = useState<WorkspaceFilesSnapshot | null>()
  const [copyNotice, setCopyNotice] = useState<{ path: string; ok: boolean }>()
  useEffect(() => {
    if (!copyNotice) return
    const timer = setTimeout(() => setCopyNotice(undefined), 1500)
    return () => clearTimeout(timer)
  }, [copyNotice])
  const [folders, setFolders] = useState<{ cwd: string; extraCwds: string[]; writeCwds: string[] } | null>(null)
  const [savingCwd, setSavingCwd] = useState(false)
  const [cwdError, setCwdError] = useState('')
  const [permBusy, setPermBusy] = useState(false)
  const [permError, setPermError] = useState('')
  const [warnMember, setWarnMember] = useState<PublicBotRecord>()
  const standing = useStandingPolicy()
  const roomFrozen = session?.permission === 'read-only'
  const memberOverrides = session?.memberPermissions ?? {}
  const applySessionPerm = async (permission?: AgentPermissionPreset, memberPermissions?: Record<string, AgentPermissionPreset>) => {
    if (!onConfigureSession || permBusy) return
    setPermBusy(true)
    setPermError('')
    try {
      await onConfigureSession({ permission, ...(memberPermissions !== undefined ? { memberPermissions } : {}) })
      setWarnMember(undefined)
    } catch (err) {
      setPermError(err instanceof Error ? err.message : t("设置未保存"))
    } finally {
      setPermBusy(false)
    }
  }
  const updateMemberPerm = (member: PublicBotRecord, nextPreset: AgentPermissionPreset) => {
    const memberDefault = member.permissionPreset ?? standing
    const next = { ...memberOverrides }
    if (nextPreset === memberDefault) delete next[member.id]
    else next[member.id] = nextPreset
    void applySessionPerm(undefined, next)
  }
  const extraCwdsKey = (room.extraCwds ?? []).join('\n')
  const writeCwdsKey = initialWriteCwds(room).join('\n')

  useEffect(() => {
    setMemory(room.channelMemory ?? '')
  }, [room.id, room.channelMemory])

  useEffect(() => {
    setFolders(null)
    setCwdError('')
  }, [room.id, room.cwd, extraCwdsKey, writeCwdsKey])

  useEffect(() => {
    setSaveNotice('')
  }, [room.id])

  useEffect(() => {
    const request = new AbortController()
    setWorkspace(undefined)
    void ceteApi.listWorkspaceFiles(room.id, request.signal, false, sessionId)
      .then(setWorkspace, () => { if (!request.signal.aborted) setWorkspace(null) })
    return () => request.abort()
  }, [room.id, sessionId, room.cwd, extraCwdsKey])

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
      setSaveNotice(t("已保存，本群所有成员可见"))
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
        workspaceWriteCwds: folders.writeCwds,
      })
      onSaved(updated)
      setFolders(null)
    } catch (err) {
      setCwdError(err instanceof Error ? err.message : String(err))
    } finally {
      setSavingCwd(false)
    }
  }

  const dirs = workspaceDirs(workspace)
  return (
    <>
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
                <span className="cete_chip" data-tone="warn">{t("未保存")}</span>
              ) : null}
            </span>
            <button type="button" className="cete_btn cete_btn_sm" onClick={onEditMemory}>{t("群聊记忆")}</button>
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
              {!folders && <button
                type="button"
                className="cete_btn cete_btn_sm"
                disabled={bound || savingCwd}
                onClick={() => {
                  setCwdError('')
                  if (bound) return
                  setFolders({ cwd: room.cwd ?? '', extraCwds: room.extraCwds ?? [], writeCwds: initialWriteCwds(room) })
                }}
              >
                {bound ? t("会话项目") : (workspace?.isCustomCwd ? t("更换目录") : t("绑定目录"))}
              </button>}
            </div>
          </div>
          {folders ? (
            <form className="cete_proj_cwd_form" onSubmit={handleSaveCwd}>
              <WorkspaceFoldersField
                compact
                {...folders}
                onChange={(cwd, extraCwds, writeCwds) => setFolders({ cwd, extraCwds, writeCwds })}
              />
              {cwdError ? <Notice tone="error">{cwdError}</Notice> : null}
              <div className="cete_proj_drawer_row">
                <span className="cete_hint">{t("群聊中的智能体共用这个工作区。")}</span>
                <div className="cete_workspace_actions">
                  <button type="button" className="cete_btn" disabled={savingCwd} onClick={() => { setFolders(null); setCwdError('') }}>
                    {t("取消")}
                  </button>
                  <button type="submit" className="cete_btn cete_btn_primary" disabled={savingCwd}>
                    {savingCwd ? t("保存中…") : t("保存目录")}
                  </button>
                </div>
              </div>
            </form>
          ) : dirs.length ? dirs.map(dir => {
            const problem = folderProblem(dir)
            const copied = copyNotice?.path === dir.workspaceDir ? copyNotice.ok ? t("已复制") : t("复制失败") : t("复制路径")
            return <React.Fragment key={dir.workspaceDir}>
              <div className="cete_proj_drawer_path">
                <span className="cete_chip">{dir.isPrimary ? dir.isCustomCwd ? t("主目录") : t("托管目录") : t("附加目录")}</span>
                <code>{dir.workspaceDir}</code>
                <button type="button" className="cete_icon_btn" title={copied} aria-label={copied}
                  onClick={() => void copyText(dir.workspaceDir).then(ok => setCopyNotice({ path: dir.workspaceDir, ok }))}>
                  <Icon name={copied === t("已复制") ? 'check' : 'copy'} size={14} />
                </button>
              </div>
              {problem && <div className="cete_hint">{problem}</div>}
            </React.Fragment>
          }) : (
            <div className="cete_hint">{workspace === undefined ? t("正在读取目录…") : t("未能读取工作区目录。")}</div>
          )}
        </section>

        <section className="cete_proj_drawer_sec">
          <div className="cete_proj_drawer_sec_head">
            <span>{t("群成员")} · {members.length}</span>
            <button type="button" className="cete_btn cete_btn_sm" onClick={onEditRoom}>{t("增减成员")}</button>
          </div>
          {warnMember && (
            <FullAccessWarning cancel={() => setWarnMember(undefined)}
              confirm={() => updateMemberPerm(warnMember, 'danger-full-access')} />
          )}
          {permError && <Notice tone="error">{permError}</Notice>}
          <div className="cete_proj_member_list">
            {members.map(m => {
              const effective = m.mode === 'agent' ? effectiveMemberPermission(m, session, standing, true) : null
              const perm = effective ? permissionOptions[effective] : null
              const overridden = m.mode === 'agent' && !roomFrozen && memberOverrides[m.id] !== undefined
              const memberName = displayRosterName(m)
              const memberDesc = displayBotDescription(m)
              return (
                <div key={m.id} className="cete_roster_pop_row">
                  <BotAvatar
                    preset={m.avatarPreset}
                    seed={m.id}
                    color={m.avatarColor}
                    letter={(m.avatarEmoji ? t(m.avatarEmoji) : '') || memberName.slice(0, 1)}
                    size={24}
                    animate
                  />
                  <div className="cete_roster_pop_info">
                    <div className="cete_roster_pop_name">
                      <span>{memberName}</span>
                      {perm && effective ? (
                        onConfigureSession && !roomFrozen ? (
                          <select
                            className="cete_perm_pill"
                            data-tone={perm.tone}
                            aria-label={t("{name} 在当前会话的权限", { name: memberName })}
                            title={overridden ? t("本会话已自定义，点击调整") : t("调整 {name} 在当前会话的权限", { name: memberName })}
                            value={effective}
                            disabled={permBusy}
                            onChange={event => {
                              const chosen = event.target.value as AgentPermissionPreset
                              if (permissionOptions[chosen].danger && effective !== chosen) setWarnMember(m)
                              else updateMemberPerm(m, chosen)
                            }}
                          >
                            {desktopPolicies.map(preset => (
                              <option key={preset} value={preset}>{permissionOptions[preset].title}</option>
                            ))}
                          </select>
                        ) : (
                          <button
                            type="button"
                            className="cete_perm_pill"
                            data-tone={perm.tone}
                            title={roomFrozen ? t("本会话已设为全群只读") : t("点击查看或调整 {name} 的执行权限", { name: memberName })}
                            onClick={() => onEditMemberPermissions?.(m)}
                          >
                            {roomFrozen ? t("全群只读") : perm.title}
                          </button>
                        )
                      ) : null}
                      {overridden && <span className="cete_chip">{t("本会话")}</span>}
                    </div>
                    <div className="cete_roster_pop_desc">{memberDesc || t("群成员")}</div>
                  </div>
                  <div className="cete_roster_pop_acts">
                    <button type="button" className="cete_icon_btn" title={t("点击在输入框 @{name}", { name: memberName })}
                      aria-label={t("点击在输入框 @{name}", { name: memberName })} onClick={() => onMention(m.name)}>@</button>
                    <button type="button" className="cete_icon_btn" title={t("私信 {name}", { name: memberName })} onClick={() => onOpenBot(m.id)}>
                      <Icon name="mail" size={15} />
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      </div>
    </>
  )
}
