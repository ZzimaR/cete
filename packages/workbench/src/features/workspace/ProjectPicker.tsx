import { desktopPolicies } from '@cete/contracts/desktop.ts'
import { FullAccessWarning } from '../agents/AccessFields.tsx'
import { Notice } from '../../components/ui/Notice.tsx'
import { useId, useState } from 'react'
import type { AgentPermissionPreset, PublicBotRecord } from '@cete/contracts/types.ts'
import { ceteApi } from '../../api/index.ts'
import { defaultPermission, effectiveMemberPermission, permissionOptions, useStandingPolicy } from '../agents/permissionOptions.ts'
import { BotAvatar } from '../../components/avatars/avatars.tsx'
import { displayBotName, displayRosterName, t } from '../../i18n/index.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { PickerMenu, ProjectAccess } from '../conversation/ComposerControls.tsx'
import type { ProjectNotes } from '@cete/contracts/projects.ts'
import type { WorkSessions } from '../sessions/useWorkSessions.ts'
import { folderKey, projectAt, projectName } from './projects.ts'

type FolderProps = { bot: PublicBotRecord; sessions: WorkSessions }

function folderOptions({ bot, sessions }: FolderProps) {
  const { projects, active } = sessions
  const cwd = (active?.project ?? bot).cwd ?? ''
  const recent = projects.filter(item => item.openedAtMs).sort((a, b) => b.openedAtMs! - a.openedAtMs!).slice(0, 24)
  const paths = [cwd, ...recent.map(item => item.cwd), bot.cwd ?? '', '']
    .filter((path, i, all) => all.findIndex(other => folderKey(other) === folderKey(path)) === i)
  const selected = (path: string) => !sessions.missingFolder && folderKey(cwd) === folderKey(path)
  const open = async (path?: string) => {
    if (path === undefined || !selected(path)) await sessions.openProject(path)
  }
  return { cwd, recent, paths, selected, open }
}

export function SessionFolders({ bot, sessions }: FolderProps) {
  const { paths, selected, open } = folderOptions({ bot, sessions })
  const [error, setError] = useState('')
  const pick = (path?: string) => {
    setError('')
    void open(path).catch(e => setError(e instanceof Error ? e.message : t("Settings not saved")))
  }
  const disabled = sessions.pending || sessions.switching
  return <section className="cete_session_folders" aria-label={t("Working folder")}>
    <header><strong>{t("Working folder")}</strong>
      <button type="button" className="cete_text_action" disabled={disabled} onClick={() => pick()}>
        <Icon name="plus" size={14} />{t("Choose folder…")}
      </button>
    </header>
    {[...paths.filter(Boolean).slice(0, 3), ''].map(path =>
      <button type="button" className="cete_menu_row" key={path} aria-pressed={selected(path)}
        title={path || projectName()} disabled={disabled} onClick={() => pick(path)}>
        <Icon name={path ? 'folder' : 'layers'} size={18} />
        <span>{path ? projectName(path, paths) : t("Start from scratch")}
          <small dir={path ? 'rtl' : undefined}><bdi dir="ltr">{path || t("Use the workspace managed by Cete")}</bdi></small></span>
        {selected(path) && <Icon name="check" size={16} />}
      </button>)}
    {(error || sessions.missingFolder) && <Notice tone="error">{error || t("Folder unavailable. Choose another folder.")}</Notice>}
  </section>
}

export function ProjectPicker({ bot, bots, sessions, edit, onMoved }: {
  bot: PublicBotRecord
  bots: PublicBotRecord[]
  sessions: WorkSessions
  edit: () => void
  onMoved: () => void
}) {
  const id = useId()
  const accessId = id + '-access'
  const { projects, loadFolders } = sessions
  const [saving, setSaving] = useState(false)
  const busy = saving || sessions.switching
  const [error, setError] = useState('')
  const [panel, setPanel] = useState<'recent' | 'notes' | 'extra'>('recent')
  const [value, setValue] = useState('')
  const [saved, setSaved] = useState<ProjectNotes>({ notes: '' })
  const [warning, setWarning] = useState<{ preset: AgentPermissionPreset; memberId?: string }>()
  const row = sessions.active
  const project = row?.project
  const { cwd, recent, paths, selected, open: selectFolder } = folderOptions({ bot, sessions })
  const current = sessions.missingFolder ? undefined : projectAt(projects, cwd)
  const known = projects.map(item => item.cwd)
  const standing = useStandingPolicy()
  const room = bot.kind === 'room'
  const chat = !room && bot.mode === 'chat'
  const agentMembers = room
    ? bot.memberIds
      .map(memberId => bots.find(item => item.id === memberId))
      .filter((item): item is PublicBotRecord => Boolean(item && item.kind === 'bot' && item.mode === 'agent'))
    : []
  const roomFrozen = room && row?.permission === 'read-only'
  const memberOverrides = row?.memberPermissions ?? {}
  const overrideCount = room ? agentMembers.filter(member => memberOverrides[member.id] !== undefined).length : 0
  const ownDefault = defaultPermission(bot, standing)
  const activePreset = room ? row?.permission : effectiveMemberPermission(bot, row, standing, false)
  const label = chat ? t("Chat only")
    : room ? (roomFrozen ? t("All read-only") : overrideCount > 0 ? t("Member permissions") + ' · ' + overrideCount : t("Member permissions"))
    : permissionOptions[activePreset ?? standing].title
  const close = (key = id) => document.getElementById(key)?.hidePopover()
  const run = async (fn: () => Promise<void>) => {
    if (busy) return
    setError('')
    setSaving(true)
    try { await fn() }
    catch (e) { setError(e instanceof Error ? e.message : t("Settings not saved")) }
    finally { setSaving(false) }
  }
  const open = async (path?: string) => {
    await selectFolder(path)
    close()
  }
  const apply = (permission?: AgentPermissionPreset, memberPermissions?: Record<string, AgentPermissionPreset>, keepOpen = false) => run(async () => {
    await sessions.configure({ permission, ...(memberPermissions !== undefined ? { memberPermissions } : {}) })
    setWarning(undefined)
    if (!keepOpen) close(accessId)
  })
  const setMemberPermission = (member: PublicBotRecord, nextPreset: AgentPermissionPreset) => {
    const memberDefault = member.permissionPreset ?? standing
    const next = { ...memberOverrides }
    if (nextPreset === memberDefault) delete next[member.id]
    else next[member.id] = nextPreset
    void apply(undefined, next, true)
  }
  const back = () => { setPanel('recent'); setError(''); setValue(''); setWarning(undefined) }
  const notes = () => run(async () => {
    if (!current) return
    const result = await ceteApi.projectNotes({ id: current.id, targetId: bot.id })
    setValue(result.notes)
    setSaved(result)
    setPanel('notes')
  })
  const chooseMoved = () => run(async () => {
    const dir = await window.ceteDesktop.chooseFolder()
    if (!dir || !current) return
    await loadFolders(bot.id, { action: 'move', id: current.id, cwd: dir })
    onMoved()
    close()
  })
  const save = () => run(async () => {
    if (panel === 'notes') {
      if (current) await ceteApi.projectNotes({ id: current.id, targetId: bot.id, notes: value, expected: saved.notes })
    } else if (row && project) {
      await sessions.configure({
        project: { ...project, extraCwds: value.split(/\r?\n/).filter(Boolean) },
        permission: row.permission,
        memberPermissions: row.memberPermissions,
      })
    }
    close()
  })
  const others = saved.copies?.filter(copy => copy.targetId !== bot.id) ?? []
  const settings = (label: string) => <button type="button" className="cete_menu_row cete_model_settings" onClick={() => {
    close(); close(accessId); edit()
  }}><Icon name="settings" size={15} />{label}</button>
  const warnedMember = warning?.memberId ? agentMembers.find(item => item.id === warning.memberId) : undefined
  return <>
    <button type="button" className="cete_project_access cete_folder_switch" popoverTarget={id}
      title={cwd || projectName()} aria-label={t("Working folder") + ' · ' + projectName(cwd)}
      onClick={() => { back(); void loadFolders(bot.id).catch(() => setError(t("Unable to load folders"))) }}>
      <Icon name="folder" size={15} /><span>{projectName(cwd, known)}</span><Icon name="chevronDown" size={11} />
    </button>
    <PickerMenu id={id} label={panel === 'notes' ? t("Project conventions") : panel === 'extra' ? t("Additional folders") : t("Working folder")}
      align="start" onDismiss={back}>
      <div className="cete_project_choices">
        {panel === 'recent' ? <>
          <button type="button" className="cete_menu_row" disabled={busy} onClick={() => void run(() => open())}><Icon name="plus" size={15} />{t("Open folder…")}</button>
          {paths.map(path => <div className="cete_project_choice" key={path}>
            <button type="button" className="cete_menu_row" disabled={busy} aria-pressed={selected(path)} onClick={() => void run(() => open(path))}>
              <Icon name="folder" size={15} /><span>{projectName(path, known)}<small>{path || t("Default Cete-managed folder")}</small></span>
              {selected(path) && <Icon name="check" size={14} />}
            </button>
            {!selected(path) && projectAt(recent, path) && <button type="button" className="cete_menu_row" aria-label={t("Remove from recent folders") + ' · ' + path}
              onClick={() => void run(async () => { await loadFolders(bot.id, { action: 'hide', id: projectAt(recent, path)!.id, targetId: bot.id }) })}>
              <Icon name="close" size={13} /></button>}
          </div>)}
          {current && row?.contextMode !== 'clean' && <button type="button" className="cete_menu_row" onClick={notes} disabled={busy}>
            <Icon name="book" size={15} />{t("Project conventions")}</button>}
          {current && <button type="button" className="cete_menu_row" onClick={chooseMoved} disabled={busy}>
            <Icon name="arrowRight" size={15} />{t("The folder has moved…")}</button>}
          {project && (!row?.draft || row.confirmedId) && <button type="button" className="cete_menu_row" disabled={busy} onClick={() => {
            setValue(project.extraCwds?.join('\n') ?? '')
            setPanel('extra')
          }}><Icon name="folder" size={15} />{t("Additional folders")}</button>}
          {(!row?.draft || row.confirmedId) && <small>{t("Choosing another folder starts a new session.")}</small>}
          {settings(t("Folder permissions"))}
        </> : <>
          <small>{panel === 'notes' ? t("Shared by every agent and room that works in this project. Does not change access.")
            : t("One absolute path per line. Additional folders are read-only.")}</small>
          {panel === 'notes' && others.length > 0 && <Notice tone="info">
            {t("Rooms and agents used to keep separate versions. After you save, everyone uses the text below.")}
          </Notice>}
          <textarea rows={6} className="cete_textarea" value={value} maxLength={panel === 'notes' ? 2400 : 4096}
            aria-label={panel === 'notes' ? t("Project conventions") : t("Folders")} onChange={e => setValue(e.target.value)} />
          {panel === 'notes' && others.map(copy => {
            const owner = bots.find(item => item.id === copy.targetId)
            return <button type="button" className="cete_menu_row" key={copy.targetId} disabled={busy || value.includes(copy.notes)}
              onClick={() => setValue([value.trim(), copy.notes].filter(Boolean).join('\n\n'))}>
              <Icon name="plus" size={15} /><span>{t("Add what \"{name}\" wrote", { name: owner ? displayBotName(owner.id, owner.name) : t("Deleted") })}
                <small>{copy.notes}</small></span></button>
          })}
          <button type="button" className="cete_menu_row" disabled={busy || value.length > 4096} onClick={save}>
            <Icon name="check" size={15} />{t("Save")}</button>
          <button type="button" className="cete_menu_row" onClick={back}>{t("Back")}</button>
        </>}
        {error && <Notice tone="error">{error}</Notice>}
      </div>
    </PickerMenu>
    <ProjectAccess bot={bot} label={label} menu={accessId} />
    <PickerMenu id={accessId} align="start" label={t("Permissions · This session only")} onDismiss={back}>
      <div className="cete_project_choices">
        {warning?.preset === 'danger-full-access' ? <FullAccessWarning cancel={() => setWarning(undefined)}
          confirm={() => {
            if (warnedMember) setMemberPermission(warnedMember, 'danger-full-access')
            else void apply(warning.preset === ownDefault ? undefined : warning.preset)
          }} /> : chat ? <small>{t("Chat only. Switch to Agent to edit files.")}</small> : room ? <>
          <button type="button" className="cete_menu_row" disabled={busy} aria-pressed={!roomFrozen}
            onClick={() => void apply(undefined, memberOverrides, true)}>
            <span><span>{t("Each member's own access")}</span>
              <small>{t("Each member uses the permissions below in this session.")}</small></span>
            {!roomFrozen && <Icon name="check" size={15} />}
          </button>
          <button type="button" className="cete_menu_row" disabled={busy} aria-pressed={roomFrozen}
            onClick={() => void apply('read-only', memberOverrides)}>
            <span><span>{t("All read-only")}</span>
              <small>{t("Pause file edits and commands for every member in this session.")}</small></span>
            {roomFrozen && <Icon name="check" size={15} />}
          </button>
          {!roomFrozen && agentMembers.length > 0 && (
            <div className="cete_room_perm_list" role="group" aria-label={t("Session member permissions")}>
              <div className="cete_room_perm_head">
                <span>{t("Session member permissions")}</span>
                {overrideCount > 0 && (
                  <button type="button" className="cete_text_action" disabled={busy}
                    onClick={() => void apply(undefined, {}, true)}>{t("Restore defaults")}</button>
                )}
              </div>
              {agentMembers.map(member => {
                const name = displayRosterName(member)
                const effective = effectiveMemberPermission(member, row, standing, true)
                const overridden = memberOverrides[member.id] !== undefined
                return (
                  <div key={member.id} className="cete_room_perm_row">
                    <BotAvatar
                      preset={member.avatarPreset}
                      seed={member.id}
                      color={member.avatarColor}
                      letter={(member.avatarEmoji ? t(member.avatarEmoji) : '') || name.slice(0, 1)}
                      size={18}
                      animate={false}
                    />
                    <span className="cete_room_perm_who" title={name}>
                      <span>{name}</span>
                      {overridden && <i className="cete_chip">{t("This session")}</i>}
                    </span>
                    <select
                      className="cete_member_perm_select"
                      aria-label={t("Permissions for {name} in this session", { name })}
                      value={effective}
                      disabled={busy}
                      onChange={event => {
                        const chosen = event.target.value as AgentPermissionPreset
                        if (permissionOptions[chosen].danger && effective !== chosen) {
                          setWarning({ preset: chosen, memberId: member.id })
                        } else {
                          setMemberPermission(member, chosen)
                        }
                      }}
                    >
                      {desktopPolicies.map(preset => (
                        <option key={preset} value={preset}>{permissionOptions[preset].title}</option>
                      ))}
                    </select>
                  </div>
                )
              })}
            </div>
          )}
        </> : <>
          {desktopPolicies.map(presetId => {
            const option = permissionOptions[presetId]
            const isCurrent = activePreset === presetId
            return <button type="button" className="cete_menu_row" key={presetId} disabled={busy} aria-pressed={isCurrent} onClick={() => {
              if (option.danger && !isCurrent) setWarning({ preset: presetId })
              else void apply(presetId === ownDefault ? undefined : presetId)
            }}>
              <span><span>{option.title}</span>
                {presetId === ownDefault && <> <i className="cete_chip">{t("Default")}</i></>}
                <small>{option.desc}</small></span>
              {isCurrent && <Icon name="check" size={15} />}</button>
          })}
        </>}
        {error && <Notice tone="error">{error}</Notice>}
        {settings(t("Advanced"))}
      </div>
    </PickerMenu>
  </>
}
