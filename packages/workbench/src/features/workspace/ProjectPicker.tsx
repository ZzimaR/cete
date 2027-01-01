import { sessionWorkspace, type SessionWorkspace } from '@cete/contracts/sessions/workspace.ts'
import { readWorkspaceFolders, WorkspaceFoldersField } from './WorkspaceFoldersField.tsx'
import { Notice } from '../../components/ui/Notice.tsx'
import { useRef, useState } from 'react'
import type { PublicBotRecord } from '@cete/contracts/types.ts'
import { ceteApi } from '../../api/index.ts'
import { displayBotName, t } from '../../i18n/index.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { PickerMenu, usePickerAction } from '../conversation/ComposerControls.tsx'
import type { ProjectNotes } from '@cete/contracts/projects.ts'
import type { WorkSessions } from '../sessions/useWorkSessions.ts'
import { folderKey, projectAt, projectName } from './projects.ts'

type FolderProps = { bot: PublicBotRecord; sessions: WorkSessions }

function folderOptions({ bot, sessions }: FolderProps) {
  const { projects, active } = sessions
  const { cwd } = sessionWorkspace(bot, active)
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
  return <section className="cete_session_folders" data-single={paths.length === 1 && !sessions.missingFolder || undefined} aria-label={t("Working folder")}>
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
  const { id, close, run, busy: saving, error, clearError, settings } = usePickerAction(edit)
  const { projects, loadFolders } = sessions
  const busy = saving || sessions.switching || sessions.pending
  const [panel, setPanel] = useState<'recent' | 'notes' | 'folders'>('recent')
  const [value, setValue] = useState('')
  const [saved, setSaved] = useState<ProjectNotes>({ notes: '' })
  const row = sessions.active
  const project = row?.project
  const workspace = sessionWorkspace(bot, row)
  const { recent, paths, selected, open: selectFolder } = folderOptions({ bot, sessions })
  const current = sessions.missingFolder ? undefined : projectAt(projects, (project ?? bot).cwd)
  const known = projects.map(item => item.cwd)
  const open = async (path?: string) => {
    await selectFolder(path)
    close()
  }
  const back = () => { setPanel('recent'); clearError(); setValue('') }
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
    if (current) await ceteApi.projectNotes({ id: current.id, targetId: bot.id, notes: value, expected: saved.notes })
    close()
  })
  const others = saved.copies?.filter(copy => copy.targetId !== bot.id) ?? []
  return <>
    <button type="button" className="cete_project_access cete_folder_switch" popoverTarget={id}
      title={[workspace.cwd || projectName(), ...workspace.extraCwds].join('\n')}
      aria-label={t("Working folder") + ' · ' + projectName(workspace.cwd)}
      onClick={() => { back(); void run(async () => { await loadFolders(bot.id) }) }}>
      <Icon name="folder" size={15} /><span>{projectName(workspace.cwd, workspace.extraCwds)}{workspace.extraCwds.length > 0 && ' +' + workspace.extraCwds.length}</span><Icon name="chevronDown" size={11} />
    </button>
    <PickerMenu id={id} label={panel === 'notes' ? t("Project conventions") : panel === 'folders' ? t("Session folders") : t("Working folder")}
      align="start" onDismiss={back}>
      <div className="cete_project_choices">
        {panel === 'folders' ? <SessionFolderEditor initial={workspace} busy={busy} back={back}
          save={folders => void run(async () => { await sessions.configure({ workspace: folders }); close() })} />
        : panel === 'recent' ? <>
          {row && <button type="button" className="cete_menu_row" disabled={busy} onClick={() => setPanel('folders')}>
            <Icon name="folder" size={15} />{t("Session folders")}</button>}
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
          {settings}
        </> : <>
          <small>{t("Shared by every agent and room that works in this project. Does not change access.")}</small>
          {others.length > 0 && <Notice tone="info">
            {t("Rooms and agents used to keep separate versions. After you save, everyone uses the text below.")}
          </Notice>}
          <textarea rows={6} className="cete_textarea" value={value} maxLength={2400}
            aria-label={t("Project conventions")} onChange={e => setValue(e.target.value)} />
          {others.map(copy => {
            const owner = bots.find(item => item.id === copy.targetId)
            return <button type="button" className="cete_menu_row" key={copy.targetId} disabled={busy || value.includes(copy.notes)}
              onClick={() => setValue([value.trim(), copy.notes].filter(Boolean).join('\n\n'))}>
              <Icon name="plus" size={15} /><span>{t("Add what \"{name}\" wrote", { name: owner ? displayBotName(owner.id, owner.name) : t("Deleted") })}
                <small>{copy.notes}</small></span></button>
          })}
          <button type="button" className="cete_menu_row" disabled={busy || value.length > 2400} onClick={save}>
            <Icon name="check" size={15} />{t("Save")}</button>
          <button type="button" className="cete_menu_row" onClick={back}>{t("Back")}</button>
        </>}
        {error && <Notice tone="error">{error}</Notice>}
      </div>
    </PickerMenu>
  </>
}

function SessionFolderEditor({ initial, busy, back, save }: {
  initial: SessionWorkspace
  busy: boolean
  back: () => void
  save: (workspace: SessionWorkspace) => void
}) {
  const [folders, setFolders] = useState(initial)
  const root = useRef<HTMLDivElement>(null)
  return <div ref={root}>
    <WorkspaceFoldersField compact keepManagedPrimary {...folders}
      hint={t("Use @ to choose a folder for one message. Session and member permissions still apply.")}
      onChange={(cwd, extraCwds, writeCwds) => setFolders({ cwd, extraCwds, writeCwds })} />
    <button type="button" className="cete_menu_row" disabled={busy}
      onClick={() => save({ ...folders, ...readWorkspaceFolders(root.current!, folders.cwd, folders.extraCwds, true) })}>
      <Icon name="check" size={15} />{t("Save")}</button>
    <button type="button" className="cete_menu_row" disabled={busy} onClick={back}>{t("Back")}</button>
  </div>
}
