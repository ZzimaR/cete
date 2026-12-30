import { useEffect, useState } from 'react'
import type { ExtensionDashboard, PluginBundle, ServiceDraft, ServiceSummary } from '@cete/contracts/desktop.ts'
import type { ModelOptions } from '@cete/contracts/model-options.ts'
import type { HarnessDraft, PluginHarnessState, PluginIcon, PluginPlatform, ProviderPreset } from '@cete/contracts/plugins.ts'
import type { PublicBotRecord } from '@cete/contracts/types.ts'
import { ceteApi } from '../../api/index.ts'
import { Icon, type IconName } from '../../components/ui/icons.tsx'
import { Notice } from '../../components/ui/Notice.tsx'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog.tsx'
import { Empty } from '../../components/ui/ui.tsx'
import { Tabs } from '../../components/ui/Tabs.tsx'
import { PageHeader } from '../../components/ui/PageFrame.tsx'
import { t } from '../../i18n/index.ts'
import { updatePreferences, useWorkbenchPreferences } from '../../preferences/workbenchPreferences.ts'
import { ProviderMark } from '../models/ProviderMark.tsx'
import { SettingGroup, SettingRow } from '../settings/rows.tsx'
import { SkillCenter, type SkillCenterProps } from '../skills/SkillCenter.tsx'
import { PluginCard, PluginDetail, PluginGrid } from './PluginCards.tsx'
import { ServiceEditor, type Manage } from './ServiceEditor.tsx'
import { HarnessEditor } from './HarnessEditor.tsx'
import { PlanPluginCard, PlanPluginDetail, planPlugins } from './PlanPlugins.tsx'
import { pluginThemeKey, syncInstalledExtensions } from './pluginContributions.ts'

function endpoint(item: ServiceDraft) {
  return 'url' in item ? item.url : [item.command, ...item.args, ...(item.env ?? []).map(name => name + '=…')].join(' ')
}

function harnessCommand(item: HarnessDraft) {
  return [item.command, ...item.args, ...(item.env ?? []).map(name => name + '=…')].join(' ')
}

function PluginBadge({ name, icon }: { name: string; icon?: PluginIcon }) {
  if (icon?.symbol) {
    return <span className="cete_provider_mark"
      style={icon.color ? { background: icon.color + '1c', color: icon.color } : undefined}
      aria-hidden="true">
      <Icon name={icon.symbol as IconName} size={16} />
    </span>
  }
  return <ProviderMark name={name} />
}

function platformLabels(platforms?: PluginPlatform[]) {
  if (!platforms?.length) return ''
  const names: Record<PluginPlatform, string> = { win32: 'Windows', darwin: 'macOS', linux: 'Linux' }
  return platforms.map(p => names[p]).join(' · ')
}

/** Compare three-part versions as numbers. */
function newer(next: string, current: string) {
  const [a, b] = [next, current].map(version => version.split('.').map(Number))
  const at = a!.findIndex((part, i) => part !== b![i])
  return at >= 0 && a![at]! > b![at]!
}

/** What a plugin brings, such as "1 个模型引擎 · 2 个技能 · 1 个智能体". */
function contents({ harnesses = [], providers = [], skills, agents, services, commands = [], themes = [] }: PluginBundle) {
  return [
    harnesses.length && (harnesses.length === 1 ? t("1 个模型引擎") : t("{count} 个模型引擎", { count: harnesses.length })),
    providers.length && (providers.length === 1 ? t("1 个服务商预设") : t("{count} 个服务商预设", { count: providers.length })),
    skills.length && (skills.length === 1 ? t("1 个技能") : t("{count} 个技能", { count: skills.length })),
    agents.length && (agents.length === 1 ? t("1 个智能体") : t("{count} 个智能体", { count: agents.length })),
    services.length && (services.length === 1 ? t("1 个服务") : t("{count} 个服务", { count: services.length })),
    commands.length && (commands.length === 1 ? t("1 个命令") : t("{count} 个命令", { count: commands.length })),
    themes.length && (themes.length === 1 ? t("1 个主题") : t("{count} 个主题", { count: themes.length })),
  ].filter(Boolean).join(' · ')
}

function ProviderPresetPanel({ preset, onClose, onSaved }: {
  preset: ProviderPreset; onClose: () => void; onSaved: (name: string) => void
}) {
  const [apiKey, setApiKey] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const save = async () => {
    setSaving(true)
    setError('')
    try {
      const modelIds = preset.models.map(item => item.id)
      const saved = await window.ceteDesktop.saveSettings({
        upsertCustomProvider: {
          name: preset.name,
          baseUrl: preset.baseUrl,
          protocol: preset.protocol,
          model: modelIds[0]!,
          models: modelIds,
          enabled: modelIds,
          ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
        },
      })
      const created = [...saved.customProviders].reverse().find(item => item.baseUrl === preset.baseUrl && item.name === preset.name)
      const options: Record<string, ModelOptions> = {}
      for (const m of preset.models) {
        if (m.name || m.contextWindow) {
          options[m.id] = {
            ...(m.name ? { name: m.name } : {}),
            ...(m.contextWindow ? { contextWindow: m.contextWindow } : {}),
          }
        }
      }
      if (created && Object.keys(options).length) {
        await window.ceteDesktop.saveSettings({ updateProvider: { id: created.id, options } })
      }
      onSaved(preset.name)
    } catch {
      setError(t("连接服务商失败，请检查密钥或稍后重试。"))
    } finally {
      setSaving(false)
    }
  }

  return <SettingGroup title={t("连接 {name}", { name: preset.name })}
    note={preset.description ? `${preset.description} · ${preset.baseUrl}` : preset.baseUrl}>
    {error && <Notice tone="error" onClose={() => setError('')}>{error}</Notice>}
    <SettingRow label={t("API 密钥（可留空）")} hint={preset.keyUrl ?
      <a href={preset.keyUrl} target="_blank" rel="noreferrer">{t("获取密钥")}</a> : preset.baseUrl}>
      <input className="cete_input" type="password" autoComplete="off" spellCheck={false}
        value={apiKey} placeholder={t("输入 API 密钥")} onChange={e => setApiKey(e.target.value)} />
    </SettingRow>
    <div className="cete_extension_actions">
      <button type="button" className="cete_btn" disabled={saving} onClick={onClose}>{t("取消")}</button>
      <button type="button" className="cete_btn cete_btn_primary" disabled={saving} onClick={() => void save()}>
        {saving ? t("处理中…") : t("保存并连接")}
      </button>
    </div>
  </SettingGroup>
}

function Plugin({ plugin, installed, approve, back, manage, connect, connectHarness, added }: {
  plugin: PluginBundle; installed?: PluginBundle; approve?: () => void; back: () => void; manage: Manage
  connect: (item: ServiceDraft) => void; connectHarness: (item: HarnessDraft) => void; added: () => void
}) {
  const [confirm, setConfirm] = useState(false)
  const [message, setMessage] = useState('')
  const [problem, setProblem] = useState('')
  const [preset, setPreset] = useState<ProviderPreset>()
  const prefs = useWorkbenchPreferences()
  async function create(work: () => Promise<unknown>) {
    setProblem('')
    try { await work(); setMessage(t("已创建独立副本。")); added() }
    catch { setProblem(t("创建失败，请检查名称是否已存在。")) }
  }
  // On an update, point at what the reader has not agreed to before.
  const mark = (
    group: 'harnesses' | 'providers' | 'services' | 'skills' | 'agents' | 'commands' | 'themes',
    item: object,
  ) => {
    if (!installed) return
    const key = (one: object) => 'id' in one ? String((one as { id: string }).id) : String((one as { name: string }).name)
    const list = (installed[group] ?? []) as object[]
    const before = list.find(one => key(one) === key(item))
    return !before ? <span className="cete_chip" data-tone="warn">{t("新增")}</span>
      : JSON.stringify(before) !== JSON.stringify(item) ? <span className="cete_chip" data-tone="warn">{t("有改动")}</span> : undefined
  }
  const row = (key: string, label: string, hint: string, badge: React.ReactNode, act?: string, run?: () => void) =>
    <SettingRow key={key} label={<>{label}{badge}</>} hint={hint}>
      {!approve && act && run && <button type="button" className="cete_btn" onClick={run}>{act}</button>}
    </SettingRow>
  const harnesses = plugin.harnesses ?? []
  const providers = plugin.providers ?? []
  const commands = plugin.commands ?? []
  const themes = plugin.themes ?? []
  const facts: Array<readonly [string, React.ReactNode]> = [
    [t("版本"), installed && installed.version !== plugin.version ? installed.version + ' → ' + plugin.version : plugin.version],
    [t("包含"), contents(plugin)],
    [t("标识"), plugin.id],
    ...(plugin.author ? [[t("作者"), plugin.author] as const] : []),
    ...(plugin.platforms?.length ? [[t("支持系统"), platformLabels(plugin.platforms)] as const] : []),
    ...(plugin.homepage ? [[t("主页"), <a key="home" href={plugin.homepage} target="_blank" rel="noreferrer">{plugin.homepage}</a>] as const] : []),
  ]
  return <PluginDetail mark={<PluginBadge name={plugin.name} icon={plugin.icon} />} name={plugin.name} summary={plugin.description ?? contents(plugin)} back={back}
    facts={facts}
    actions={!approve && <>
      <button type="button" className="cete_btn cete_btn_sm" onClick={() => void manage({ action: 'export', id: plugin.id })}>{t("导出清单")}</button>
      <button type="button" className="cete_btn cete_btn_sm cete_btn_danger" onClick={() => setConfirm(true)}>{t("卸载")}</button>
    </>}>
    {confirm && <ConfirmDialog
      title={t("移除插件清单？")}
      message={t("移除插件清单？单独配置的服务和已创建的副本会保留。")}
      confirmLabel={t("确认卸载")}
      onCancel={() => setConfirm(false)}
      onConfirm={() => { setConfirm(false); void manage({ action: 'uninstall', id: plugin.id }) }}
    />}
    {(message || problem) && <Notice tone={problem ? 'error' : 'success'}>{problem || message}</Notice>}
    {preset && !approve && <ProviderPresetPanel preset={preset} onClose={() => setPreset(undefined)} onSaved={name => {
      setPreset(undefined)
      setMessage(t("已添加服务商「{name}」，可在「模型」设置中管理。", { name }))
    }} />}
    {harnesses.length > 0 && <SettingGroup title={t("模型引擎 (ACP)")}>{harnesses.map(item =>
      row(item.id, item.name, (item.description ? item.description + ' · ' : '') + harnessCommand(item), mark('harnesses', item), t("连接引擎"), () => connectHarness(item)))}</SettingGroup>}
    {providers.length > 0 && <SettingGroup title={t("服务商预设")}>{providers.map(item =>
      row(item.id, item.name,
        `${item.protocol === 'anthropic' ? 'Anthropic' : 'OpenAI'} · ${t("{count} 个模型", { count: item.models.length })} · ${item.baseUrl}`,
        mark('providers', item), t("连接服务商"), () => setPreset(item)))}</SettingGroup>}
    {plugin.skills.length > 0 && <SettingGroup title={t("技能")}>{plugin.skills.map(skill =>
      row(skill.name, skill.name, skill.instructions, mark('skills', skill), t("添加技能"), () => void create(() => ceteApi.saveSkill(skill))))}</SettingGroup>}
    {plugin.agents.length > 0 && <SettingGroup title={t("智能体")}>{plugin.agents.map(bot =>
      row(bot.name, bot.name, bot.systemPrompt, mark('agents', bot), t("创建智能体"), () => void create(() => ceteApi.saveBot({ ...bot, mode: 'chat' }))))}</SettingGroup>}
    {plugin.services.length > 0 && <SettingGroup title={t("MCP 服务")}>{plugin.services.map(item =>
      row(item.id, item.id, endpoint(item), mark('services', item), t("配置服务"), () => connect(item)))}</SettingGroup>}
    {commands.length > 0 && <SettingGroup title={t("斜杠命令")}>{commands.map(cmd =>
      row(cmd.name, '/' + cmd.name, cmd.description, mark('commands', cmd)))}</SettingGroup>}
    {themes.length > 0 && <SettingGroup title={t("主题方案")}>{themes.map(theme => {
      const paletteKey = pluginThemeKey(plugin.id, theme.id)
      const active = prefs.palette === paletteKey
      return <SettingRow key={theme.id} label={<>{theme.name}{mark('themes', theme)}</>} hint={t("包含 {count} 项配色令牌", { count: Object.keys(theme.colors).length })}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <span style={{ display: 'inline-flex', gap: 4 }}>
            {Object.values(theme.colors).slice(0, 4).map(([light], i) =>
              <span key={i} style={{ width: 14, height: 14, borderRadius: 4, background: light, border: '1px solid var(--cete-line)' }} />)}
          </span>
          {!approve && <button type="button" className="cete_btn cete_btn_sm" disabled={active}
            onClick={() => { updatePreferences({ palette: paletteKey }); setMessage(t("已切换到主题「{name}」。", { name: theme.name })) }}>
            {active ? t("当前使用中") : t("使用主题")}
          </button>}
        </span>
      </SettingRow>
    })}</SettingGroup>}
    {approve && <Notice tone="warning" title={t("安装前请核对以上内容")} actions={<>
      <button type="button" className="cete_btn cete_btn_sm" onClick={back}>{t("取消")}</button>
      <button type="button" className="cete_btn cete_btn_sm" onClick={approve}>{t("确认安装")}</button>
    </>}>
      {t("安装或替换同名插件不会自动运行程序、访问网络或授权工具。服务和引擎需另行配置。")}
      {(plugin.services.some(s => 'command' in s) || harnesses.length > 0) && t("本地程序将以你的系统账户运行。")}
      {plugin.services.some(s => 'url' in s) && t("远程服务会收到你批准的工具参数。")}
    </Notice>}
  </PluginDetail>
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
  const [harnessDraftState, setHarnessDraftState] = useState<HarnessDraft>()
  const [addingSource, setAddingSource] = useState(false)
  const [sourceName, setSourceName] = useState('')
  const [sourceUrl, setSourceUrl] = useState('')
  const [problem, setProblem] = useState('')
  const [detail, setDetail] = useState('')
  /** The plugin whose page is open, by its id. A built-in one is named after its plan. */
  const [opened, setOpened] = useState('')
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
      syncInstalledExtensions(result.plugins, result.servers)
      setState(result)
      return result
    } catch { setProblem(t("扩展设置暂不可用，请检查配置或稍后再试。")) }
    finally { setBusy(false) }
  }
  useEffect(() => { void manage({ action: 'list' }); loadBots() }, [])
  const reset = () => {
    setOpened(''); setDraft(undefined); setHarnessDraftState(undefined); setAddingSource(false); setProblem('')
    setState(prev => ({ ...prev, preview: undefined }))
  }
  const connect = (service: ServiceDraft) => {
    if (state.servers.some(s => s.id === service.id)) { setProblem(t("服务标识已存在，请先管理原服务。")); return }
    setTab('services')
    setDraft(service)
  }
  const connectHarness = (harness: HarnessDraft) => {
    setOpened('')
    setTab('installed')
    setHarnessDraftState(harness)
  }
  const change = (server: ServiceSummary) => void manage({ action: 'set', id: server.id, enabled: !server.enabled,
    roles: server.roles, selected: server.selected })
  const toggleHarness = (harness: PluginHarnessState) => void manage({ action: 'set-harness', id: harness.id, enabled: !harness.enabled })
  const shared = { manage, connect, connectHarness, added: () => { loadBots(); void props.onChanged() } }
  const open = (next: PluginTab) => {
    reset(); setTab(next)
    if (next === 'market' && !state.market) void manage({ action: 'market' })
  }
  const addSource = async () => {
    const res = await manage({ action: 'add-source', name: sourceName.trim(), url: sourceUrl.trim() })
    if (res) { setAddingSource(false); setSourceName(''); setSourceUrl('') }
  }
  const plugin = state.plugins.find(item => item.id === opened)
  const plan = planPlugins.find(id => id === opened)
  const sources = state.sources ?? []
  const multipleSources = sources.length > 1
  const fromFolder = <button type="button" className="cete_btn" onClick={() => void manage({ action: 'folder' })}>
    <Icon name="folder" size={15} />{t("从文件夹安装")}</button>
  return <div className="cete_extensions" aria-busy={busy}>
    <Tabs<PluginTab> look="line" label={t("插件")} value={tab} onChange={open} items={[{ id: 'installed', label: t("已安装") }, { id: 'market', label: t("插件市场") },
      { id: 'skills', label: t("技能") }, { id: 'services', label: t("MCP 服务") }]} />
    {busy && <div className="cete_hint" role="status"><span className="cete_spinner" /> {t("处理中…")}</div>}
    {problem && <Notice tone="error" onClose={() => setProblem('')}>{problem}{detail && <pre className="cete_service_output">{detail}</pre>}</Notice>}
    <fieldset className="cete_extensions" disabled={busy}>
    {state.preview ? <Plugin key={state.preview.id} plugin={state.preview} installed={state.plugins.find(p => p.id === state.preview!.id)} {...shared} back={reset} approve={async () => {
      const { id } = state.preview!
      if (await manage({ action: 'install', ticket: state.ticket! })) { setTab('installed'); setOpened(id) }
    }} /> : tab === 'skills' ? <SkillCenter {...props} /> : tab === 'services' ? draft ? <ServiceEditor initial={draft} bots={bots} manage={manage} close={reset}
      existing={state.servers.find(s => s.id === draft.id)} taken={state.servers.map(s => s.id)} /> :
      <SettingGroup title={t("服务列表")} note={t("只向获授权的智能体提供工具，每次调用仍需批准。")} action={
        <button type="button" className="cete_btn cete_btn_primary" onClick={() => setDraft({ id: '', command: '', args: [] })}>
          <Icon name="plus" size={15} />{t("添加服务")}</button>}>
        {state.servers.map(server => <SettingRow key={server.id} label={<><Icon name={'url' in server ? 'globe' : 'terminal'} size={15} />
          {server.id} <span className="cete_chip">{'url' in server ? 'HTTP' : 'stdio'}</span>
          {server.tools.some(tool => tool.uiResourceUri) && <span className="cete_chip">UI App</span>}</>}
          hint={<>{server.enabled ? t("已启用") : t("已停用")} · {t("{count} 个工具", { count: server.selected.length })} ·
            {' '}{t("{count} 个智能体", { count: server.roles.length })}{server.hasKey && ' · ' + t("系统加密")}<br />{endpoint(server)}</>}>
          <button type="button" className="cete_btn cete_btn_sm" onClick={() => change(server)}>{server.enabled ? t("停用") : t("启用")}</button>
          <button type="button" className="cete_btn cete_btn_sm" onClick={() => setDraft(server)}>{t("管理")}</button>
        </SettingRow>)}
        {!busy && !state.servers.length && <Empty lead={<Icon name="wrench" size={21} />} title={t("还没有 MCP 服务")}>
          {t("连接本地程序或远程服务，再选择工具和智能体。")}</Empty>}
      </SettingGroup> : tab === 'installed' ? harnessDraftState ? <HarnessEditor initial={harnessDraftState}
        existing={state.harnesses?.find(item => item.id === harnessDraftState.id)}
        taken={(state.harnesses ?? []).map(item => item.id)} manage={manage} close={reset} />
        : plan ? <PlanPluginDetail id={plan} back={reset} />
        : plugin ? <Plugin key={plugin.id} {...shared} plugin={plugin} back={reset} /> : <>
        <SettingGroup title={t("连接订阅方案")}>
          <PluginGrid>{planPlugins.map(id => <PlanPluginCard key={id} id={id} open={() => setOpened(id)} />)}</PluginGrid>
        </SettingGroup>
        <SettingGroup title={t("外部模型引擎 (ACP)")} note={t("通过标准 ACP 协议接入其他本机模型或编码引擎，启用后直接出现在模型列表中。")}
          action={<button type="button" className="cete_btn" onClick={() => setHarnessDraftState({ id: '', name: '', command: '', args: ['acp'] })}>
            <Icon name="plus" size={14} />{t("添加 ACP 引擎")}</button>}>
          {(state.harnesses ?? []).map(harness => <SettingRow key={harness.id}
            label={<><Icon name="terminal" size={15} /> {harness.name} <span className="cete_chip">ACP</span></>}
            hint={<>{harness.enabled ? t("已启用") : t("已停用")} · {t("{count} 个模型", { count: harness.models.length })}
              {harness.hasKey && ' · ' + t("系统加密")}<br />{harnessCommand(harness)}</>}>
            <button type="button" className="cete_btn cete_btn_sm" onClick={() => toggleHarness(harness)}>{harness.enabled ? t("停用") : t("启用")}</button>
            <button type="button" className="cete_btn cete_btn_sm" onClick={() => void manage({ action: 'refresh-harness', id: harness.id })}>{t("刷新")}</button>
            <button type="button" className="cete_btn cete_btn_sm" onClick={() => setHarnessDraftState(harness)}>{t("管理")}</button>
          </SettingRow>)}
        </SettingGroup>
        <SettingGroup title={t("我的插件")} action={state.plugins.length > 0 && fromFolder}>
          {state.plugins.length ? <PluginGrid>{state.plugins.map(item => <PluginCard key={item.id} mark={<PluginBadge name={item.name} icon={item.icon} />} name={item.name}
            summary={item.description ?? contents(item)} note={item.version + (item.description ? ' · ' + contents(item) : '')} open={() => setOpened(item.id)} />)}</PluginGrid>
            : !busy && <div>
              <Empty lead={<Icon name="wrench" size={21} />} title={t("还没有安装插件")}>{t("插件可以带来模型引擎、技能、智能体和 MCP 服务。")}</Empty>
              <div className="cete_extension_actions" data-center="">
                <button type="button" className="cete_btn cete_btn_primary" onClick={() => open('market')}>{t("浏览插件市场")}</button>{fromFolder}
              </div>
            </div>}
        </SettingGroup>
      </> : <>
        <SettingGroup title={t("可用插件")} note={t("下载后会校验版本和 SHA-256，安装前可审查清单。")}
          action={<button type="button" className="cete_icon_btn" title={t("刷新")} aria-label={t("刷新")} onClick={() => void manage({ action: 'market' })}><Icon name="refresh" /></button>}>
          {!!state.market?.length && <PluginGrid>{state.market.map(item => {
            const current = state.plugins.find(plugin => plugin.id === item.id)?.version
            const update = current && newer(item.version, current)
            const sourceTag = multipleSources && item.sourceName ? ' · ' + (item.sourceId === 'official' ? t("Cete 官方市场") : item.sourceName) : ''
            return <PluginCard key={(item.sourceId ?? 'official') + ':' + item.id} mark={<PluginBadge name={item.name} icon={item.icon} />} name={item.name} summary={item.description ?? t("打开查看包含的内容。")}
              note={(update ? current + ' → ' + item.version : item.version) + sourceTag} open={() => void manage({ action: 'download', id: item.id, sourceId: item.sourceId })}>
              {current && <span className="cete_chip" data-tone={update ? 'warn' : undefined}>{update ? t("可更新") : t("已安装")}</span>}
            </PluginCard>
          })}</PluginGrid>}
          {!busy && !state.market?.length && <Empty>{t("暂无可用插件")}</Empty>}
        </SettingGroup>
        <SettingGroup title={t("市场源")} note={t("支持官方市场、第三方 HTTPS 索引或本机插件目录。")}
          action={<div className="cete_extension_actions">
            <button type="button" className="cete_btn cete_btn_sm" onClick={() => void manage({ action: 'folder-source' })}>
              <Icon name="folder" size={14} />{t("添加本地目录")}</button>
            <button type="button" className="cete_btn cete_btn_sm" onClick={() => setAddingSource(v => !v)}>
              <Icon name="plus" size={14} />{t("添加市场源")}</button>
          </div>}>
          {addingSource && <>
            <SettingRow label={t("名称")}>
              <input className="cete_input" value={sourceName} maxLength={60} placeholder={t("例如 团队插件库")}
                onChange={e => setSourceName(e.target.value)} />
            </SettingRow>
            <SettingRow label={t("索引地址")} hint={t("填写 HTTPS 的 index.json 地址或目录地址。")}>
              <input className="cete_input" value={sourceUrl} spellCheck={false} placeholder="https://example.com/market/index.json"
                onChange={e => setSourceUrl(e.target.value)} />
            </SettingRow>
            <div className="cete_extension_actions">
              <button type="button" className="cete_btn cete_btn_sm" onClick={() => setAddingSource(false)}>{t("取消")}</button>
              <button type="button" className="cete_btn cete_btn_sm cete_btn_primary" disabled={!sourceName.trim() || !sourceUrl.trim()} onClick={() => void addSource()}>
                {t("添加")}</button>
            </div>
          </>}
          {sources.map(source => <SettingRow key={source.id}
            label={<>{source.builtin ? t("Cete 官方市场") : source.name}{' '}
              {source.builtin ? <span className="cete_chip">{t("官方")}</span>
                : !/^https:\/\//i.test(source.url) && <span className="cete_chip">{t("本地")}</span>}</>}
            hint={source.url}>
            {!source.builtin && <button type="button" className="cete_btn cete_btn_sm" onClick={() => void manage({ action: 'remove-source', id: source.id })}>
              {t("移除")}</button>}
          </SettingRow>)}
        </SettingGroup>
      </>}
    </fieldset>
  </div>
}
