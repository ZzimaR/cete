import { sessionWorkspace, type SessionWorkspace } from '@cete/contracts/sessions/workspace.ts'
import { desktopPolicies } from '@cete/contracts/desktop.ts'
import type { SessionAccess } from '@cete/contracts/sessions/catalog.ts'
import { Notice } from '../../components/ui/Notice.tsx'
import type { RoomView } from './useInspector.ts'
import { displayError, displayBotDescription, displayRosterName, t } from '../../i18n/index.ts'
import { panelEntry, panelKey, rememberPanel } from './panelHistory.ts'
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
import { effectiveMemberPermission, initialWriteCwds, memberPermissionChange, permissionOptions, useStandingPolicy } from '../agents/permissionOptions.ts'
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
  const flowKey = panelKey('flow', room.id, taskState.sessionId)
  const [restored, setRestored] = useState(() => panelEntry(flowKey).selected)
  const [target, selectTarget] = useState<string>()
  const setTarget = (selected: string) => {
    selectTarget(selected)
    setRestored(undefined)
    rememberPanel(flowKey, { selected })
  }
  useEffect(() => {
    if (focus?.conversationId === room.id) {
      setTarget(focus.taskId)
      setTab('flow')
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
  const [folders, setFolders] = useState<SessionWorkspace | null>(null)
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
      setPermError(err instanceof Error ? err.message : t("Settings not saved"))
    } finally {
      setPermBusy(false)
    }
  }
  const updateMemberPerm = (member: PublicBotRecord, nextPreset: AgentPermissionPreset) => {
    const next = memberPermissionChange(memberOverrides, member, nextPreset, standing)
    void applySessionPerm(undefined, next)
  }
  const extraCwdsKey = (room.extraCwds ?? []).join('\n')
  const active = sessionWorkspace(room, session)
  const sessionFolders = [active.cwd, ...active.extraCwds].join('\n')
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
    if (bound && !sessionId) return
    void ceteApi.listWorkspaceFiles(room.id, request.signal, false, sessionId)
      .then(setWorkspace, () => { if (!request.signal.aborted) setWorkspace(null) })
    return () => request.abort()
  }, [room.id, sessionId, sessionFolders, bound])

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
      setSaveNotice(t("Saved. Every member of this room can see it."))
      setTimeout(() => setSaveNotice(''), 2500)
    } catch (err) {
      setSaveNotice(displayError(err))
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
      setCwdError(displayError(err))
    } finally {
      setSavingCwd(false)
    }
  }

  const dirs = workspaceDirs(workspace)
  return (
    <>
      {tab !== 'overview' && <div className="cete_proj_drawer_body cete_work" key={tab}>
        {tab === 'flow' ? <RoomFlow key={room.id} id={room.id} state={taskState} target={target ?? restored} setTarget={setTarget} onJump={onJump}
          onMissing={restored ? () => { setRestored(undefined); rememberPanel(flowKey) } : undefined} />
          : <RoomResults key={room.id} id={room.id} state={taskState} onJump={onJump} onFlow={task => { setTarget(task.id); setTab('flow') }} />}
      </div>}
      <div className="cete_proj_drawer_body" style={tab === 'overview' ? undefined : { display: 'none' }}>
        <RoomTasks key={room.id} id={room.id} state={taskState} />
        <section className="cete_proj_drawer_sec">
          <div className="cete_proj_drawer_sec_head">
            <span className="cete_proj_memo_title">
              <span>{t("Room notes")}</span>
              {dirty ? (
                <span className="cete_chip" data-tone="warn">{t("Unsaved")}</span>
              ) : null}
            </span>
            <button type="button" className="cete_btn cete_btn_sm" onClick={onEditMemory}>{t("Room memory")}</button>
          </div>
          <p className="cete_hint">{t("Record the room goal, agreements, or decisions already made. Every member in this room uses them when replying.")}</p>
          <textarea
            className="cete_textarea"
            aria-label={t("Room notes")}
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
            placeholder={t("For example: goals, background, tech stack, output rules, or decisions already made…")}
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
              {saving ? t("short::Saving…") : t("Save notes")}
            </button>
          </div>
        </section>

        <section className="cete_proj_drawer_sec">
          <div className="cete_proj_drawer_sec_head">
            <span>{t("Shared workspace")}</span>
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
                {bound ? t("Working folder") : (workspace?.isCustomCwd ? t("Change directory") : t("Link directory"))}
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
                <span className="cete_hint">{t("Agents in this room share this workspace.")}</span>
                <div className="cete_workspace_actions">
                  <button type="button" className="cete_btn" disabled={savingCwd} onClick={() => { setFolders(null); setCwdError('') }}>
                    {t("Cancel")}
                  </button>
                  <button type="submit" className="cete_btn cete_btn_primary" disabled={savingCwd}>
                    {savingCwd ? t("short::Saving…") : t("Save directory")}
                  </button>
                </div>
              </div>
            </form>
          ) : bound && !sessionId ? <div className="cete_proj_drawer_path"><code>{active.cwd || t("Managed workspace")}</code></div>
            : dirs.length ? dirs.map(dir => {
            const problem = folderProblem(dir)
            const copied = copyNotice?.path === dir.workspaceDir ? copyNotice.ok ? t("Copied") : t("Copy failed") : t("Copy path")
            return <React.Fragment key={dir.workspaceDir}>
              <div className="cete_proj_drawer_path">
                <span className="cete_chip">{dir.isPrimary ? dir.isCustomCwd ? t("Primary") : t("Managed directory") : t("Extra")}</span>
                <code>{dir.workspaceDir}</code>
                <button type="button" className="cete_icon_btn" title={copied} aria-label={copied}
                  onClick={() => void copyText(dir.workspaceDir).then(ok => setCopyNotice({ path: dir.workspaceDir, ok }))}>
                  <Icon name={copied === t("Copied") ? 'check' : 'copy'} size={14} />
                </button>
              </div>
              {problem && <div className="cete_hint">{problem}</div>}
            </React.Fragment>
          }) : (
            <div className="cete_hint">{workspace === undefined ? t("Reading directory…") : t("Couldn't read the workspace directory.")}</div>
          )}
        </section>

        <section className="cete_proj_drawer_sec">
          <div className="cete_proj_drawer_sec_head">
            <span>{t("Members")} · {members.length}</span>
            <button type="button" className="cete_btn cete_btn_sm" onClick={onEditRoom}>{t("Edit members")}</button>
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
                            aria-label={t("Permissions for {name} in this session", { name: memberName })}
                            title={overridden ? t("Customized for this session; click to change") : t("Change permissions for {name} in this session", { name: memberName })}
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
                            title={roomFrozen ? t("This session is set to read-only for all members") : t("View or adjust execution permissions for {name}", { name: memberName })}
                            onClick={() => onEditMemberPermissions?.(m)}
                          >
                            {roomFrozen ? t("All read-only") : perm.title}
                          </button>
                        )
                      ) : null}
                      {overridden && <span className="cete_chip">{t("This session")}</span>}
                    </div>
                    <div className="cete_roster_pop_desc">{memberDesc || t("Members")}</div>
                  </div>
                  <div className="cete_roster_pop_acts">
                    <button type="button" className="cete_icon_btn" title={t("Mention @{name}", { name: memberName })}
                      aria-label={t("Mention @{name}", { name: memberName })} onClick={() => onMention(m.name)}>@</button>
                    <button type="button" className="cete_icon_btn" title={t("Message {name}", { name: memberName })} onClick={() => onOpenBot(m.id)}>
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
