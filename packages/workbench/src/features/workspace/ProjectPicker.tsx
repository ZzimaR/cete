import { FullAccessWarning } from '../agents/AccessFields.tsx'
import { Notice } from '../../components/ui/Notice.tsx'
import { useId, useState } from 'react'
import { isAgentPermissionPreset, type AgentPermissionPreset, type PublicBotRecord } from '@cete/contracts/types.ts'
import { ceteApi } from '../../api/index.ts'
import { defaultPermission, permissionSummary, permissionOptions, permissionOptionOrder, useStandingPolicy } from '../agents/permissionOptions.ts'
import { displayBotName, t } from '../../i18n/index.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { PickerMenu, ProjectAccess } from '../conversation/ComposerControls.tsx'
import type { ProjectNotes, ProjectRecord } from '@cete/contracts/projects.ts'
import type { WorkSessions } from '../sessions/useWorkSessions.ts'
import { folderKey, projectAt, projectName } from './projects.ts'

export function ProjectPicker({ bot, bots, sessions, presets, edit, onMoved }: {
  bot: PublicBotRecord
  bots: PublicBotRecord[]
  sessions: WorkSessions
  presets: AgentPermissionPreset[]
  edit: () => void
  onMoved: () => void
}) {
  const id = useId()
  const accessId = id + '-access'
  const [projects, setProjects] = useState<ProjectRecord[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [panel, setPanel] = useState<'recent' | 'open' | 'move' | 'notes' | 'extra'>('recent')
  const [value, setValue] = useState('')
  const [saved, setSaved] = useState<ProjectNotes>({ notes: '' })
  const [warning, setWarning] = useState<AgentPermissionPreset>()
  const row = sessions.active
  const project = row?.project
  const cwd = (project ?? bot).cwd ?? ''
  const current = projectAt(projects, cwd)
  const recent = projects.filter(item => item.openedAtMs).sort((a, b) => b.openedAtMs! - a.openedAtMs!).slice(0, 24)
  const known = projects.map(item => item.cwd)
  const desktop = !!window.ceteDesktop
  const options = permissionOptions(desktop)
  const standing = useStandingPolicy()
  const summary = permissionSummary(bot, standing)
  const room = bot.kind === 'room'
  const chat = !room && bot.mode === 'chat'
  const locked = !room && bot.permissionPreset === 'read-only'
  const preset = locked ? 'read-only' : row?.permission
  const label = chat ? t("仅对话") : !preset ? desktop && project ? t("只读") : summary
    : isAgentPermissionPreset(preset) ? options[preset].title : summary
  const allowedPresets = permissionOptionOrder.filter(id => presets.includes(id) && (!room || id === 'read-only' ||
    desktop && project && id === 'workspace-write'))
  // A desktop project session starts read-only, so it has no agent default to follow.
  const follows = !desktop || !project
  const own = follows ? defaultPermission(bot, standing) : undefined
  const inherited = own && allowedPresets.includes(own) ? own : undefined
  const close = (key = id) => document.getElementById(key)?.hidePopover()
  const run = async (fn: () => Promise<void>) => {
    if (busy) return
    setError('')
    setBusy(true)
    try { await fn() }
    catch (e) { setError(e instanceof Error ? e.message : t("设置未保存")) }
    finally { setBusy(false) }
  }
  const open = async (path: string) => {
    await sessions.openProject(path, projectName(path).slice(0, 160), presets.includes('read-only') ? 'read-only' : undefined)
    close()
  }
  const apply = (permission?: AgentPermissionPreset) => run(async () => {
    if (!desktop && (permission === 'danger-full-access' || permission === 'auto') && warning !== permission) {
      setWarning(permission)
      return
    }
    await sessions.configure({ permission })
    close(accessId)
  })
  const back = () => { setPanel('recent'); setError(''); setValue(''); setWarning(undefined) }
  const chooseFolder = () => run(async () => {
    if (!window.ceteDesktop) { setPanel('open'); return }
    const dir = await window.ceteDesktop.chooseFolder()
    if (dir) await open(dir)
  })
  const notes = () => run(async () => {
    if (!current) return
    const result = await ceteApi.projectNotes({ id: current.id, targetId: bot.id })
    setValue(result.notes)
    setSaved(result)
    setPanel('notes')
  })
  const move = async (folder: string) => {
    if (!current) return
    setProjects(await ceteApi.listProjects({ action: 'move', id: current.id, cwd: folder }))
    onMoved()
    close()
  }
  const chooseMoved = () => run(async () => {
    if (!window.ceteDesktop) { setValue(cwd); setPanel('move'); return }
    const dir = await window.ceteDesktop.chooseFolder()
    if (dir) await move(dir)
  })
  const save = () => run(async () => {
    if (panel === 'open') return open(value.trim())
    if (panel === 'move') return move(value.trim())
    if (panel === 'notes') {
      if (current) await ceteApi.projectNotes({ id: current.id, targetId: bot.id, notes: value, expected: saved.notes })
    } else if (row && project) {
      await sessions.configure({ project: { ...project, extraCwds: value.split(/\r?\n/).filter(Boolean) }, permission: row.permission })
    }
    close()
  })
  const paths = [cwd, ...recent.map(item => item.cwd), bot.cwd ?? '', '']
    .filter((path, i, all) => all.findIndex(other => folderKey(other) === folderKey(path)) === i)
  const path = panel === 'open' || panel === 'move'
  const others = saved.copies?.filter(copy => copy.targetId !== bot.id) ?? []
  const settings = <button type="button" className="cete_menu_row cete_model_settings" onClick={() => {
    close(); close(accessId); edit()
  }}><Icon name="settings" size={15} />{t("高级设置")}</button>
  return <>
    <button type="button" className="cete_project_access cete_folder_switch" popoverTarget={id}
      title={cwd || projectName()} aria-label={t("切换项目") + ' · ' + projectName(cwd)}
      onClick={() => { back(); void ceteApi.listProjects().then(setProjects).catch(() => setProjects([])) }}>
      <Icon name="folder" size={15} /><span>{projectName(cwd, known)}</span><Icon name="chevronDown" size={11} />
    </button>
    <PickerMenu id={id} label={panel === 'notes' ? t("项目约定") : panel === 'extra' ? t("附加目录") : t("切换项目")}
      align="start" onDismiss={back}>
      <div className="cete_project_choices">
        {panel === 'recent' ? <>
          <button type="button" className="cete_menu_row" disabled={busy} onClick={chooseFolder}><Icon name="plus" size={15} />{t("打开文件夹…")}</button>
          {paths.map(path => <div className="cete_project_choice" key={path}>
            <button type="button" className="cete_menu_row" disabled={busy} aria-pressed={!!project && path === cwd} onClick={() => void run(() => open(path))}>
              <Icon name="folder" size={15} /><span>{projectName(path, known)}<small>{path || t("Cete 管理的默认目录")}</small></span>
              {!!project && path === cwd && <Icon name="check" size={14} />}
            </button>
            {path !== cwd && projectAt(recent, path) && <button type="button" className="cete_menu_row" aria-label={t("从最近项目移除") + ' · ' + path}
              onClick={() => void run(async () => setProjects(await ceteApi.listProjects({ action: 'hide', id: projectAt(recent, path)!.id })))}>
              <Icon name="close" size={13} /></button>}
          </div>)}
          {current && row?.contextMode !== 'clean' && <button type="button" className="cete_menu_row" onClick={notes} disabled={busy}>
            <Icon name="book" size={15} />{t("项目约定")}</button>}
          {current && <button type="button" className="cete_menu_row" onClick={chooseMoved} disabled={busy}>
            <Icon name="arrowRight" size={15} />{t("文件夹换了位置…")}</button>}
          {project && !row?.draft && <button type="button" className="cete_menu_row" disabled={busy} onClick={() => {
            setValue(project.extraCwds?.join('\n') ?? '')
            setPanel('extra')
          }}><Icon name="folder" size={15} />{t("附加目录")}</button>}
          {!project && <small>{t("选择文件夹后，将打开独立的项目会话。")}</small>}
          {settings}
        </> : <>
          <small>{panel === 'notes' ? t("在这个项目里工作的智能体和群聊共用这份约定，不影响权限。")
            : panel === 'move' ? t("项目「{name}」的新位置。会话、约定和记忆会一起跟过去，文件不会移动。", { name: projectName(cwd) })
            : panel === 'extra' ? (desktop ? t("每行一个绝对路径。附加目录只读。") : t("每行一个绝对路径。附加目录受当前 DSH 权限约束。"))
            : t("输入 DSH 宿主上的文件夹绝对路径")}</small>
          {panel === 'notes' && others.length > 0 && <Notice tone="info">
            {t("以前每个群聊和智能体各写一份。保存后，大家都用下面这一份。")}
          </Notice>}
          <textarea rows={path ? 2 : 6} className="cete_textarea" value={value} maxLength={panel === 'notes' ? 2400 : 4096}
            aria-label={panel === 'notes' ? t("项目约定") : t("工作目录")} onChange={e => setValue(e.target.value)} />
          {panel === 'notes' && others.map(copy => {
            const owner = bots.find(item => item.id === copy.targetId)
            return <button type="button" className="cete_menu_row" key={copy.targetId} disabled={busy || value.includes(copy.notes)}
              onClick={() => setValue([value.trim(), copy.notes].filter(Boolean).join('\n\n'))}>
              <Icon name="plus" size={15} /><span>{t("加入「{name}」写的", { name: owner ? displayBotName(owner.id, owner.name) : t("已删除") })}
                <small>{copy.notes}</small></span></button>
          })}
          <button type="button" className="cete_menu_row" disabled={busy || path && !value.trim() || value.length > 4096} onClick={save}>
            <Icon name="check" size={15} />{panel === 'open' ? t("打开") : t("保存")}</button>
          <button type="button" className="cete_menu_row" onClick={back}>{t("返回")}</button>
        </>}
        {error && <Notice tone="error">{error}</Notice>}
      </div>
    </PickerMenu>
    <ProjectAccess bot={bot} label={label} menu={accessId} />
    <PickerMenu id={accessId} align="start" label={t("权限 · 仅当前会话")} onDismiss={back}>
      <div className="cete_project_choices">
        {desktop && warning === 'danger-full-access' ? <FullAccessWarning cancel={() => setWarning(undefined)}
          confirm={() => void apply(warning === inherited ? undefined : warning)} /> : chat ? <small>{t("仅对话，不调用文件工具。需要修改文件时请切换到 Agent。")}</small> : locked ? <small>{t("智能体已设为只读，请在高级设置中调整。")}</small> : <>
          {follows && !inherited && <button type="button" className="cete_menu_row" disabled={busy} aria-pressed={!preset} onClick={() => apply()}>
            <span>{room ? t("按成员各自的权限") : summary} <i className="cete_chip">{t("默认")}</i>
              <small>{room ? t("每位成员使用自己的权限设置。") : t("使用智能体自己的权限设置。")}</small></span>
            {!preset && <Icon name="check" size={15} />}</button>}
          {allowedPresets.map(id => {
            const option = options[id]
            const current = (preset ?? (follows ? inherited : 'read-only')) === id
            return <button type="button" className="cete_menu_row" key={id} disabled={busy} aria-pressed={current} onClick={() => {
              if (desktop && option.danger && !current) setWarning(id)
              else void apply(id === inherited ? undefined : id)
            }}>
              <span><span>{warning === id ? t("确认启用高权限") : option.title}</span>
                {id === inherited && <> <i className="cete_chip">{t("默认")}</i></>}
                <small>{option.desc}</small></span>
              {current && <Icon name="check" size={15} />}</button>
          })}
        </>}
        {error && <Notice tone="error">{error}</Notice>}
        {settings}
      </div>
    </PickerMenu>
  </>
}
