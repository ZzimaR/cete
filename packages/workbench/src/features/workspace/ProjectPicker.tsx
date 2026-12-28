import { Notice } from '../../components/ui/Notice.tsx'
import { useId, useState } from 'react'
import { isAgentPermissionPreset, type AgentPermissionPreset, type PublicBotRecord } from '@cete/contracts/types.ts'
import { ceteApi } from '../../api/index.ts'
import { permissionOptions, permissionOptionOrder } from '../agents/permissionOptions.ts'
import { t } from '../../i18n/index.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { defaultPermission, permissionSummary, PickerMenu, ProjectAccess } from '../conversation/ComposerControls.tsx'
import type { WorkSessions } from '../sessions/useWorkSessions.ts'

function basename(path: string) {
  return path.replace(/[/\\]+$/, '').split(/[/\\]/).pop() || path || t("托管工作区")
}

export function ProjectPicker({ bot, sessions, presets, edit }: {
  bot: PublicBotRecord
  sessions: WorkSessions
  presets: AgentPermissionPreset[]
  edit: () => void
}) {
  const id = useId()
  const accessId = id + '-access'
  const [recent, setRecent] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [panel, setPanel] = useState<'recent' | 'open' | 'notes' | 'extra'>('recent')
  const [value, setValue] = useState('')
  const [previous, setPrevious] = useState('')
  const [warning, setWarning] = useState<AgentPermissionPreset>()
  const row = sessions.active
  const project = row?.project
  const cwd = (project ?? bot).cwd ?? ''
  const desktop = !!window.ceteDesktop
  const room = bot.kind === 'room'
  const chat = !room && bot.mode === 'chat'
  const locked = !room && bot.permissionPreset === 'read-only'
  const preset = locked ? 'read-only' : row?.permission
  const label = chat ? t("仅对话") : !preset ? desktop && project ? t("只读") : permissionSummary(bot)
    : desktop && preset === 'workspace-write' ? t("修改前确认")
    : isAgentPermissionPreset(preset) ? permissionOptions[preset].title : undefined
  const allowedPresets = permissionOptionOrder.filter(id => presets.includes(id) && (!room || id === 'read-only' ||
    desktop && project && id === 'workspace-write'))
  // A desktop project session starts read-only, so it has no agent default to follow.
  const follows = !desktop || !project
  const inherited = follows ? allowedPresets.find(id => id === defaultPermission(bot)) : undefined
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
    await sessions.openProject(path, basename(path).slice(0, 160), presets.includes('read-only') ? 'read-only' : undefined)
    close()
  }
  const apply = (permission?: AgentPermissionPreset) => run(async () => {
    if ((permission === 'danger-full-access' || permission === 'auto') && warning !== permission) {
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
    if (!row) return
    const result = await ceteApi.projectNotes(bot.id, row.projectSource ?? row.id)
    setValue(result.notes)
    setPrevious(result.notes)
    setPanel('notes')
  })
  const save = () => run(async () => {
    if (panel === 'open') return open(value.trim())
    if (!row || !project) return
    if (panel === 'extra') {
      await sessions.configure({ project: { ...project, extraCwds: value.split(/\r?\n/).filter(Boolean) }, permission: row.permission })
    } else {
      await ceteApi.projectNotes(bot.id, row.projectSource ?? row.id, value, previous)
    }
    close()
  })
  const paths = [...new Set([cwd, ...recent, bot.cwd ?? '', ''])]
  const settings = <button type="button" className="cete_menu_row cete_model_settings" onClick={() => {
    close(); close(accessId); edit()
  }}><Icon name="settings" size={15} />{t("高级设置")}</button>
  return <>
    <button type="button" className="cete_project_access cete_folder_switch" popoverTarget={id}
      title={cwd || basename(cwd)} aria-label={t("切换项目") + ' · ' + basename(cwd)}
      onClick={() => { back(); void ceteApi.recentProjects().then(r => setRecent(r.paths)).catch(() => setRecent([])) }}>
      <Icon name="folder" size={15} /><span>{basename(cwd)}</span><Icon name="chevronDown" size={11} />
    </button>
    <PickerMenu id={id} label={panel === 'notes' ? t("项目记忆与约定") : panel === 'extra' ? t("附加目录") : t("切换项目")}
      align="start" onDismiss={back}>
      <div className="cete_project_choices">
        {panel === 'recent' ? <>
          <button type="button" className="cete_menu_row" disabled={busy} onClick={chooseFolder}><Icon name="plus" size={15} />{t("打开文件夹…")}</button>
          {paths.map(path => <div className="cete_project_choice" key={path}>
            <button type="button" className="cete_menu_row" disabled={busy} aria-pressed={!!project && path === cwd} onClick={() => void run(() => open(path))}>
              <Icon name="folder" size={15} /><span>{basename(path)}<small>{path || t("Cete 管理的默认目录")}</small></span>
              {!!project && path === cwd && <Icon name="check" size={14} />}
            </button>
            {path && path !== cwd && recent.includes(path) && <button type="button" className="cete_menu_row" aria-label={t("从最近项目移除") + ' · ' + path}
              onClick={() => void run(async () => setRecent((await ceteApi.recentProjects(path, true)).paths))}>
              <Icon name="close" size={13} /></button>}
          </div>)}
          {project && !row?.draft && row?.contextMode !== 'clean' && <button type="button" className="cete_menu_row" onClick={notes} disabled={busy}>
            <Icon name="book" size={15} />{t("项目记忆与约定")}</button>}
          {project && !row?.draft && <button type="button" className="cete_menu_row" disabled={busy} onClick={() => {
            setValue(project.extraCwds?.join('\n') ?? '')
            setPanel('extra')
          }}><Icon name="folder" size={15} />{t("附加目录")}</button>}
          {!project && <small>{t("选择文件夹后，将打开独立的项目会话。")}</small>}
          {settings}
        </> : <>
          <small>{panel === 'notes' ? t("同一智能体或群聊在此项目的普通会话共享，不影响权限。")
            : panel === 'extra' ? (desktop ? t("每行一个绝对路径。附加目录只读。") : t("每行一个绝对路径。附加目录受当前 DSH 权限约束。"))
            : t("输入 DSH 宿主上的文件夹绝对路径")}</small>
          <textarea rows={panel === 'open' ? 2 : 6} className="cete_input" value={value} maxLength={panel === 'notes' ? 2400 : 4096}
            aria-label={panel === 'notes' ? t("项目记忆与约定") : t("工作目录")} onChange={e => setValue(e.target.value)} />
          <button type="button" className="cete_menu_row" disabled={busy || panel === 'open' && !value.trim()} onClick={save}>
            <Icon name="check" size={15} />{panel === 'open' ? t("打开") : t("保存")}</button>
          <button type="button" className="cete_menu_row" onClick={back}>{t("返回")}</button>
        </>}
        {error && <Notice tone="error">{error}</Notice>}
      </div>
    </PickerMenu>
    <ProjectAccess bot={bot} summary={label} menu={accessId} />
    <PickerMenu id={accessId} align="start" label={t("权限 · 仅当前会话")} onDismiss={back}>
      <div className="cete_project_choices">
        {chat ? <small>{t("仅对话，不调用文件工具。需要修改文件时请切换到 Agent。")}</small> : locked ? <small>{t("智能体已设为只读，请在高级设置中调整。")}</small> : <>
          {follows && !inherited && <button type="button" className="cete_menu_row" disabled={busy} aria-pressed={!preset} onClick={() => apply()}>
            <span>{room ? t("按成员各自的权限") : permissionSummary(bot)} <i className="cete_chip">{t("默认")}</i>
              <small>{room ? t("每位成员使用自己的权限设置。") : t("使用智能体自己的权限设置。")}</small></span>
            {!preset && <Icon name="check" size={15} />}</button>}
          {allowedPresets.map(id => {
            const option = permissionOptions[id]
            const ask = desktop && id === 'workspace-write'
            const current = (preset ?? (follows ? inherited : 'read-only')) === id
            return <button type="button" className="cete_menu_row" key={id} disabled={busy} aria-pressed={current} onClick={() => apply(id === inherited ? undefined : id)}>
              <span>{warning === id ? t("确认启用高权限") : ask ? t("修改前确认") : option.title}
                {id === inherited && <> <i className="cete_chip">{t("默认")}</i></>}
                <small>{ask ? t("每次写入主目录前询问，成员只读限制仍生效。") : option.desc}</small></span>
              {current && <Icon name="check" size={15} />}</button>
          })}
        </>}
        {error && <Notice tone="error">{error}</Notice>}
        {settings}
      </div>
    </PickerMenu>
  </>
}
