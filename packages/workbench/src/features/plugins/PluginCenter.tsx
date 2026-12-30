import { useEffect, useState } from 'react'
import type { ExtensionDashboard, PluginBundle, ServiceDraft, ServiceSummary } from '@cete/contracts/desktop.ts'
import type { PublicBotRecord } from '@cete/contracts/types.ts'
import { ceteApi } from '../../api/index.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { Notice } from '../../components/ui/Notice.tsx'
import { Empty } from '../../components/ui/ui.tsx'
import { Tabs } from '../../components/ui/Tabs.tsx'
import { PageHeader } from '../../components/ui/PageFrame.tsx'
import { t } from '../../i18n/index.ts'
import { updatePreferences, useWorkbenchPreferences } from '../../preferences/workbenchPreferences.ts'
import { SettingGroup, SettingRow, Toggle } from '../settings/rows.tsx'
import { PlanUsage } from '../models/PlanUsage.tsx'
import { SkillCenter, type SkillCenterProps } from '../skills/SkillCenter.tsx'
import { ServiceEditor, type Manage } from './ServiceEditor.tsx'

function endpoint(item: ServiceDraft) {
  return 'url' in item ? item.url : [item.command, ...item.args, ...(item.env ?? []).map(name => name + '=…')].join(' ')
}

/** Compare three-part versions as numbers. */
function newer(next: string, current: string) {
  const [a, b] = [next, current].map(version => version.split('.').map(Number))
  const at = a!.findIndex((part, i) => part !== b![i])
  return at >= 0 && a![at]! > b![at]!
}

function Plugin({ plugin, installed, approve, cancel, manage, connect, added }: {
  plugin: PluginBundle; installed?: PluginBundle; approve?: () => void; cancel?: () => void; manage: Manage
  connect: (item: ServiceDraft) => void; added: () => void
}) {
  const [confirm, setConfirm] = useState(false)
  const [message, setMessage] = useState('')
  const [problem, setProblem] = useState('')
  async function create(work: () => Promise<unknown>) {
    setProblem('')
    try { await work(); setMessage(t("已创建独立副本。")); added() }
    catch { setProblem(t("创建失败，请检查名称是否已存在。")) }
  }
  // On an update, point at what the reader has not agreed to before.
  const mark = (group: 'services' | 'skills' | 'agents', item: ServiceDraft | PluginBundle['skills'][number] | PluginBundle['agents'][number]) => {
    if (!installed) return
    const name = (one: object) => 'id' in one ? one.id : (one as { name: string }).name
    const before = (installed[group] as (typeof item)[]).find(one => name(one) === name(item))
    return !before ? <span className="cete_chip" data-tone="warn">{t("新增")}</span>
      : JSON.stringify(before) !== JSON.stringify(item) ? <span className="cete_chip" data-tone="warn">{t("有改动")}</span> : undefined
  }
  return <SettingGroup title={plugin.name + ' · ' + (installed && installed.version !== plugin.version ? installed.version + ' → ' : '') + plugin.version} action={!approve &&
    <button type="button" className="cete_btn cete_btn_sm" onClick={() => void manage({ action: 'export', id: plugin.id })}>
      <Icon name="external" size={14} />{t("导出清单")}</button>}>
    {plugin.services.map(item => <SettingRow key={item.id} label={<>{item.id}{mark('services', item)}</>} hint={endpoint(item)}>
      {!approve && <button type="button" className="cete_btn" onClick={() => connect(item)}>{t("配置服务")}</button>}
    </SettingRow>)}
    {plugin.skills.map(skill => <SettingRow key={skill.name} label={<>{t("技能") + ' · ' + skill.name}{mark('skills', skill)}</>} hint={skill.instructions}>
      {!approve && <button type="button" className="cete_btn" onClick={() => void create(() => ceteApi.saveSkill(skill))}>{t("添加技能")}</button>}
    </SettingRow>)}
    {plugin.agents.map(bot => <SettingRow key={bot.name} label={<>{t("智能体") + ' · ' + bot.name}{mark('agents', bot)}</>} hint={bot.systemPrompt}>
      {!approve && <button type="button" className="cete_btn" onClick={() => void create(() =>
        ceteApi.saveBot({ ...bot, mode: 'chat' }))}>{t("创建智能体")}</button>}
    </SettingRow>)}
    {(message || problem) && <div className="cete_set_block"><Notice tone={problem ? 'error' : 'success'}>{problem || message}</Notice></div>}
    {approve ? <div className="cete_set_block"><Notice tone="warning" title={t("安装前请核对以上内容")} actions={<>
      <button type="button" className="cete_btn cete_btn_sm" onClick={cancel}>{t("取消")}</button>
      <button type="button" className="cete_btn cete_btn_sm" onClick={approve}>{t("确认安装")}</button>
    </>}>
      {t("安装或替换同名插件不会自动运行程序、访问网络或授权工具。服务需另行配置。")}
      {plugin.services.some(s => 'command' in s) && t("本地程序将以你的系统账户运行。")}
      {plugin.services.some(s => 'url' in s) && t("远程服务会收到你批准的工具参数。")}
    </Notice></div> : confirm ? <div className="cete_set_block"><Notice tone="warning" actions={<>
      <button type="button" className="cete_btn cete_btn_sm" onClick={() => setConfirm(false)}>{t("取消")}</button>
      <button type="button" className="cete_btn cete_btn_sm" onClick={() => void manage({ action: 'uninstall', id: plugin.id })}>{t("卸载")}</button>
    </>}>{t("移除插件清单？单独配置的服务和已创建的副本会保留。")}</Notice></div> :
      <div className="cete_extension_actions"><button type="button" className="cete_btn cete_btn_sm" onClick={() => setConfirm(true)}>{t("卸载")}</button></div>}
  </SettingGroup>
}

function UsagePlugins() {
  const prefs = useWorkbenchPreferences()
  if (!navigator.userAgent.includes('Windows')) return null
  return <SettingGroup title={t("套餐余量")} note={t("启用后，在此页或模型列表中每分钟通过本机官方客户端查询余量。不会发送对话。")}>
    <Toggle label="Codex" hint={t("使用本机 Codex 应用的当前账号。账号和额度可能与 Cete 连接的 ChatGPT 不同。")}
      value={prefs.codexUsage} onChange={codexUsage => updatePreferences({ codexUsage })} />
    <Toggle label="Antigravity" hint={t("需要已登录的 Antigravity CLI。开启后可查看各模型组的余量。")}
      value={prefs.antigravityUsage} onChange={antigravityUsage => updatePreferences({ antigravityUsage })} />
    <PlanUsage expanded />
  </SettingGroup>
}

export type PluginTab = 'installed' | 'market' | 'skills' | 'services'

/** The sidebar's page. Settings show the same content in a section of their own. */
export function PluginPage(props: SkillCenterProps & { tab?: PluginTab }) {
  const prefs = useWorkbenchPreferences()
  return <section className="cete_page cete_cfg_shell" aria-label={t("插件")} {...prefs.attributes}>
    <PageHeader icon="wrench" title={t("插件")} />
    <div className="cete_set_scroll"><div className="cete_set_body"><PluginCenter {...props} /></div></div>
  </section>
}

/** What is installed, what can be added, the skills and the connected services. */
export function PluginCenter({ tab: initial = 'installed', ...props }: SkillCenterProps & { tab?: PluginTab }) {
  const [tab, setTab] = useState<PluginTab>(initial)
  const [state, setState] = useState<ExtensionDashboard>({ servers: [], plugins: [] })
  const [bots, setBots] = useState<PublicBotRecord[]>([])
  const [busy, setBusy] = useState(false)
  const [draft, setDraft] = useState<ServiceDraft>()
  const [problem, setProblem] = useState('')
  const [detail, setDetail] = useState('')
  const loadBots = () => void ceteApi.listBots().then(rows => setBots(rows.filter(row => row.kind === 'bot' && row.mode === 'agent')))
    .catch(() => setProblem(t("无法读取智能体列表。")))
  const manage: Manage = async input => {
    if (busy) return
    setBusy(true)
    setProblem('')
    setDetail('')
    try {
      const result = await window.ceteDesktop.extensions(input)
      if (result.error) { setProblem(t(result.error)); setDetail(result.detail ?? ''); return }
      setState(result)
      return result
    } catch { setProblem(t("扩展设置暂不可用，请检查配置或稍后再试。")) }
    finally { setBusy(false) }
  }
  useEffect(() => { void manage({ action: 'list' }); loadBots() }, [])
  const reset = () => { setDraft(undefined); setProblem(''); setState(prev => ({ ...prev, preview: undefined })) }
  const connect = (service: ServiceDraft) => {
    if (state.servers.some(s => s.id === service.id)) { setProblem(t("服务标识已存在，请先管理原服务。")); return }
    setTab('services')
    setDraft(service)
  }
  const change = (server: ServiceSummary) => void manage({ action: 'set', id: server.id, enabled: !server.enabled,
    roles: server.roles, selected: server.selected })
  const shared = { manage, connect, added: () => { loadBots(); void props.onChanged() } }
  const open = (next: PluginTab) => {
    reset(); setTab(next)
    if (next === 'market' && !state.market) void manage({ action: 'market' })
  }
  const fromFolder = <button type="button" className="cete_btn" onClick={() => void manage({ action: 'folder' })}>
    <Icon name="folder" size={15} />{t("从文件夹安装")}</button>
  return <fieldset className="cete_extensions" disabled={busy} aria-busy={busy}>
    <Tabs<PluginTab> look="line" label={t("插件")} value={tab} onChange={open} items={[{ id: 'installed', label: t("已安装") }, { id: 'market', label: t("插件市场") },
      { id: 'skills', label: t("技能") }, { id: 'services', label: t("MCP 服务") }]} />
    {busy && <div className="cete_hint" role="status"><span className="cete_spinner" /> {t("处理中…")}</div>}
    {problem && <Notice tone="error" onClose={() => setProblem('')}>{problem}{detail && <pre className="cete_service_output">{detail}</pre>}</Notice>}
    {state.preview ? <Plugin key={state.preview.id} plugin={state.preview} installed={state.plugins.find(p => p.id === state.preview!.id)} {...shared} cancel={reset} approve={async () => {
      if (await manage({ action: 'install', ticket: state.ticket! })) setTab('installed')
    }} /> : tab === 'skills' ? <SkillCenter {...props} /> : tab === 'services' ? draft ? <ServiceEditor initial={draft} bots={bots} manage={manage} close={reset}
      existing={state.servers.find(s => s.id === draft.id)} taken={state.servers.map(s => s.id)} /> :
      <SettingGroup title={t("服务列表")} note={t("只向获授权的智能体提供工具，每次调用仍需批准。")} action={
        <button type="button" className="cete_btn cete_btn_primary" onClick={() => setDraft({ id: '', command: '', args: [] })}>
          <Icon name="plus" size={15} />{t("添加服务")}</button>}>
        {state.servers.map(server => <SettingRow key={server.id} label={<><Icon name={'url' in server ? 'globe' : 'terminal'} size={15} />
          {server.id} <span className="cete_chip">{'url' in server ? 'HTTP' : 'stdio'}</span></>}
          hint={<>{server.enabled ? t("已启用") : t("已停用")} · {t("{count} 个工具", { count: server.selected.length })} ·
            {' '}{t("{count} 个智能体", { count: server.roles.length })}{server.hasKey && ' · ' + t("系统加密")}<br />{endpoint(server)}</>}>
          <button type="button" className="cete_btn cete_btn_sm" onClick={() => change(server)}>{server.enabled ? t("停用") : t("启用")}</button>
          <button type="button" className="cete_btn cete_btn_sm" onClick={() => setDraft(server)}>{t("管理")}</button>
        </SettingRow>)}
        {!busy && !state.servers.length && <Empty lead={<Icon name="wrench" size={21} />} title={t("还没有 MCP 服务")}>
          {t("连接本地程序或远程服务，再选择工具和智能体。")}</Empty>}
      </SettingGroup> : tab === 'installed' ? <>
        {state.plugins.length > 0 ? <div className="cete_extension_actions">{fromFolder}</div>
          : !busy && <div>
            <Empty lead={<Icon name="wrench" size={21} />} title={t("还没有安装插件")}>{t("插件可以带来技能、智能体和 MCP 服务。")}</Empty>
            <div className="cete_extension_actions" data-center="">
              <button type="button" className="cete_btn cete_btn_primary" onClick={() => open('market')}>{t("浏览插件市场")}</button>{fromFolder}
            </div>
          </div>}
        {state.plugins.map(plugin => <Plugin key={plugin.id} {...shared} plugin={plugin} />)}
        <UsagePlugins />
      </> : <SettingGroup title={t("可用插件")} note={t("下载后会校验版本和 SHA-256，安装前可审查清单。")}
        action={<button type="button" className="cete_icon_btn" aria-label={t("刷新")} onClick={() => void manage({ action: 'market' })}><Icon name="refresh" /></button>}>
        {state.market?.map(item => {
          const current = state.plugins.find(plugin => plugin.id === item.id)?.version
          const update = current && newer(item.version, current)
          return <SettingRow key={item.id} label={<>{item.name}{current && <span className="cete_chip">{update ? t("可更新") : t("已安装")}</span>}</>}
            hint={update ? current + ' → ' + item.version : item.version}>
            <button type="button" className="cete_btn" onClick={() => void manage({ action: 'download', id: item.id })}>{update ? t("查看更新") : t("查看清单")}</button>
          </SettingRow>
        })}
        {!busy && !state.market?.length && <Empty>{t("暂无可用插件")}</Empty>}
      </SettingGroup>}
  </fieldset>
}
