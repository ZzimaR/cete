import { PluginViews } from './PluginViews.tsx'
import { planList, type ViewItem } from '@cete/contracts/plans.ts'
import { useDesktopSettings } from '../settings/useDesktopSettings.ts'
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
import { getLocale, t } from '../../i18n/index.ts'
import { updatePreferences, useWorkbenchPreferences } from '../../preferences/workbenchPreferences.ts'
import { ProviderMark } from '../models/ProviderMark.tsx'
import { SettingGroup, SettingRow } from '../settings/rows.tsx'
import { SkillCenter, type SkillCenterProps } from '../skills/SkillCenter.tsx'
import { PluginCard, PluginDetail, PluginGrid } from './PluginCards.tsx'
import { ServiceEditor, type Manage } from './ServiceEditor.tsx'
import { HarnessEditor } from './HarnessEditor.tsx'
import { PlanPluginCard, PlanPluginDetail } from './PlanPlugins.tsx'
import { pluginThemeKey, syncInstalledExtensions } from './pluginContributions.ts'

function endpoint(item: ServiceDraft) {
  return 'url' in item ? item.url : [item.command, ...item.args, ...(item.env ?? []).map(name => name + '=…')].join(' ')
}

function harnessCommand(item: HarnessDraft) {
  return [item.command, ...item.args, ...(item.env ?? []).map(name => name + '=…')].join(' ')
}

// Older Cete templates paired translations in a single display field.
function templateLabel(name: string, author?: string) {
  if (author !== 'Cete') return name
  const parts = name.split(' · ')
  if (parts.length !== 2 || parts.filter(part => /\p{Script=Han}/u.test(part)).length !== 1) return name
  return parts.find(part => /\p{Script=Han}/u.test(part) === (getLocale() === 'zh')) ?? name
}

function templateText(item: Pick<PluginBundle, 'name' | 'description' | 'locales' | 'author'>) {
  const language = getLocale()
  const text = item.locales?.[language]
  if (!item.locales && item.author === 'Cete') {
    const pair = item.description?.match(/^([^\p{Script=Han}]+[.!?]) (\p{Script=Han}.+[。！？])$/u)
    return { name: templateLabel(item.name, item.author), description: pair ? pair[language === 'zh' ? 2 : 1] : item.description }
  }
  return { name: text?.name ?? item.name, description: text?.description ?? item.description }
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
    harnesses.length && (harnesses.length === 1 ? t("1 model engine") : t("{count} model engines", { count: harnesses.length })),
    providers.length && (providers.length === 1 ? t("1 provider preset") : t("{count} provider presets", { count: providers.length })),
    skills.length && (skills.length === 1 ? t("1 skill") : t("{count} skills", { count: skills.length })),
    agents.length && (agents.length === 1 ? t("1 agent") : t("{count} agents", { count: agents.length })),
    services.length && (services.length === 1 ? t("1 service") : t("{count} services", { count: services.length })),
    commands.length && (commands.length === 1 ? t("1 command") : t("{count} commands", { count: commands.length })),
    themes.length && (themes.length === 1 ? t("1 theme") : t("{count} themes", { count: themes.length })),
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
      setError(t("Could not connect provider. Check your key and try again."))
    } finally {
      setSaving(false)
    }
  }

  return <SettingGroup title={t("Connect {name}", { name: preset.name })}
    note={preset.description ? `${preset.description} · ${preset.baseUrl}` : preset.baseUrl}>
    {error && <Notice tone="error" onClose={() => setError('')}>{error}</Notice>}
    <SettingRow label={t("API key (optional)")} hint={preset.keyUrl ?
      <a href={preset.keyUrl} target="_blank" rel="noreferrer">{t("Get a key")}</a> : preset.baseUrl}>
      <input className="cete_input" type="password" autoComplete="off" spellCheck={false}
        value={apiKey} placeholder={t("Enter API key")} onChange={e => setApiKey(e.target.value)} />
    </SettingRow>
    <div className="cete_extension_actions">
      <button type="button" className="cete_btn" disabled={saving} onClick={onClose}>{t("Cancel")}</button>
      <button type="button" className="cete_btn cete_btn_primary" disabled={saving} onClick={() => void save()}>
        {saving ? t("Working…") : t("Save and connect")}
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
    try { await work(); setMessage(t("Created a separate copy.")); added() }
    catch { setProblem(t("Could not create a copy. Check for duplicate names.")) }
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
    return !before ? <span className="cete_chip" data-tone="warn">{t("diff::Added")}</span>
      : JSON.stringify(before) !== JSON.stringify(item) ? <span className="cete_chip" data-tone="warn">{t("Changed")}</span> : undefined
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
    [t("Version"), installed && installed.version !== plugin.version ? installed.version + ' → ' + plugin.version : plugin.version],
    [t("Contains"), contents(plugin)],
    [t("ID"), plugin.id],
    ...(plugin.author ? [[t("Author"), plugin.author] as const] : []),
    ...(plugin.platforms?.length ? [[t("Platforms"), platformLabels(plugin.platforms)] as const] : []),
    ...(plugin.homepage ? [[t("Homepage"), <a key="home" href={plugin.homepage} target="_blank" rel="noreferrer">{plugin.homepage}</a>] as const] : []),
  ]
  const { name, description } = templateText(plugin)
  return <PluginDetail mark={<PluginBadge name={name} icon={plugin.icon} />} name={name} summary={description ?? contents(plugin)} back={back}
    facts={facts}
    actions={!approve && <>
      <button type="button" className="cete_btn cete_btn_sm" onClick={() => void manage({ action: 'export', id: plugin.id })}>{t("Export manifest")}</button>
      <button type="button" className="cete_btn cete_btn_sm cete_btn_danger" onClick={() => setConfirm(true)}>{t("Uninstall")}</button>
    </>}>
    {confirm && <ConfirmDialog
      title={t("Remove plugin manifest?")}
      message={t("Remove the manifest? Configured services and copies will remain.")}
      confirmLabel={t("confirm::Uninstall")}
      onCancel={() => setConfirm(false)}
      onConfirm={() => { setConfirm(false); void manage({ action: 'uninstall', id: plugin.id }) }}
    />}
    {(message || problem) && <Notice tone={problem ? 'error' : 'success'}>{problem || message}</Notice>}
    {preset && !approve && <ProviderPresetPanel preset={preset} onClose={() => setPreset(undefined)} onSaved={name => {
      setPreset(undefined)
      setMessage(t("Added provider “{name}”. You can manage it under Models.", { name }))
    }} />}
    {harnesses.length > 0 && <SettingGroup title={t("Model engines (ACP)")}>{harnesses.map(item =>
      row(item.id, item.name, (item.description ? item.description + ' · ' : '') + harnessCommand(item), mark('harnesses', item), t("Connect engine"), () => connectHarness(item)))}</SettingGroup>}
    {providers.length > 0 && <SettingGroup title={t("Provider presets")}>{providers.map(item =>
      row(item.id, item.name,
        `${item.protocol === 'anthropic' ? 'Anthropic' : 'OpenAI'} · ${t("{count} models", { count: item.models.length })} · ${item.baseUrl}`,
        mark('providers', item), t("Connect provider"), () => setPreset(item)))}</SettingGroup>}
    {plugin.skills.length > 0 && <SettingGroup title={t("Skills")}>{plugin.skills.map(skill =>
      row(skill.name, templateLabel(skill.name, plugin.author), skill.instructions, mark('skills', skill), t("Add skill"), () => void create(() => ceteApi.saveSkill(skill))))}</SettingGroup>}
    {plugin.agents.length > 0 && <SettingGroup title={t("Agent")}>{plugin.agents.map(bot =>
      row(bot.name, templateLabel(bot.name, plugin.author), bot.systemPrompt, mark('agents', bot), t("Create agent"), () => void create(() => ceteApi.saveBot({ ...bot, mode: 'chat' }))))}</SettingGroup>}
    {plugin.services.length > 0 && <SettingGroup title={t("MCP services")}>{plugin.services.map(item =>
      row(item.id, item.id, endpoint(item), mark('services', item), t("Configure service"), () => connect(item)))}</SettingGroup>}
    {commands.length > 0 && <SettingGroup title={t("Slash commands")}>{commands.map(cmd =>
      row(cmd.name, '/' + cmd.name, cmd.description, mark('commands', cmd)))}</SettingGroup>}
    {themes.length > 0 && <SettingGroup title={t("Themes")}>{themes.map(theme => {
      const paletteKey = pluginThemeKey(plugin.id, theme.id)
      const active = prefs.palette === paletteKey
      return <SettingRow key={theme.id} label={<>{templateLabel(theme.name, plugin.author)}{mark('themes', theme)}</>} hint={t("{count} color tokens", { count: Object.keys(theme.colors).length })}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <span style={{ display: 'inline-flex', gap: 4 }}>
            {Object.values(theme.colors).slice(0, 4).map(([light], i) =>
              <span key={i} style={{ width: 14, height: 14, borderRadius: 4, background: light, border: '1px solid var(--cete-line)' }} />)}
          </span>
          {!approve && <button type="button" className="cete_btn cete_btn_sm" disabled={active}
            onClick={() => { updatePreferences({ palette: paletteKey }); setMessage(t("Switched to theme “{name}”.", { name: templateLabel(theme.name, plugin.author) })) }}>
            {active ? t("plugin::Active") : t("Apply theme")}
          </button>}
        </span>
      </SettingRow>
    })}</SettingGroup>}
    {approve && <Notice tone="warning" title={t("Review these contents before installing")} actions={<>
      <button type="button" className="cete_btn cete_btn_sm" onClick={back}>{t("Cancel")}</button>
      <button type="button" className="cete_btn cete_btn_sm" onClick={approve}>{t("Confirm installation")}</button>
    </>}>
      {t("Installing or replacing a plugin will not automatically run programs, access the network or authorize tools. Services and engines require separate setup.")}
      {(plugin.services.some(s => 'command' in s) || harnesses.length > 0) && t(" Local programs run as your system user.")}
      {plugin.services.some(s => 'url' in s) && t(" Remote services receive approved arguments.")}
    </Notice>}
  </PluginDetail>
}

export type PluginTab = 'installed' | 'market' | 'skills' | 'services'

/** The sidebar's page. Settings show the same content in a section of their own. */
export function PluginPage(props: SkillCenterProps & { tab?: PluginTab }) {
  const prefs = useWorkbenchPreferences()
  return <section className="cete_page cete_cfg_shell" aria-label={t("Plugins")} {...prefs.attributes}>
    <PageHeader icon="wrench" title={t("Plugins")} />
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
  /** The plugin whose page is open, by its id. Plan packages and JSON templates use separate namespaces. */
  const [opened, setOpened] = useState('')
  const loadBots = () => void ceteApi.listBots().then(rows => setBots(rows.filter(row => row.kind === 'bot' && row.mode === 'agent')))
    .catch(() => setProblem(t("Could not load agents.")))
  const [views, setViews] = useState<ViewItem[]>([])
  const loadViews = async (change?: { id: string; install: boolean }) => {
    try { setViews(await window.ceteDesktop.pluginViews(change)) }
    catch { setProblem(t("Could not finish. Please try again.")) }
  }
  const [marketError, setMarketError] = useState(false)
  const refreshPlans = async () => {
    try {
      await window.ceteDesktop.planCatalog()
      await loadViews()
      setMarketError(false)
      setState(prev => ({ ...prev }))
    } catch { setMarketError(true) }
  }
  const manage: Manage = async input => {
    if (busy) return
    setBusy(true)
    if (input.action === 'market') void refreshPlans()
    setProblem('')
    setDetail('')
    try {
      const result = await window.ceteDesktop.extensions(input)
      if (result.error) { setProblem(t(result.error)); setDetail(result.detail ?? ''); return }
      syncInstalledExtensions(result.plugins, result.servers)
      setState(result)
      return result
    } catch { setProblem(t("Extensions unavailable. Check settings or retry later.")) }
    finally { setBusy(false) }
  }
  useEffect(() => { void loadViews(); void manage({ action: initial === 'market' ? 'market' : 'list' }); loadBots() }, [])
  const reset = () => {
    setOpened(''); setDraft(undefined); setHarnessDraftState(undefined); setAddingSource(false); setProblem('')
    setState(prev => ({ ...prev, preview: undefined }))
  }
  const connect = (service: ServiceDraft) => {
    if (state.servers.some(s => s.id === service.id)) { setProblem(t("That ID is in use. Manage the existing service first.")); return }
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
  const { settings } = useDesktopSettings()
  const view = views.find(item => 'view:' + item.manifest.id === opened)
  const viewCards = (installed: boolean) => views.filter(item => item.installed === installed).map(({ manifest }) =>
      <PluginCard key={manifest.id} mark={<PluginBadge name={manifest.name} />} name={manifest.name}
        summary={manifest.description[getLocale()]} open={() => setOpened('view:' + manifest.id)} />)
  const plans = planList()
  const planPlugins = plans.filter(item => settings?.planStates?.[item.id])
  const available = plans.filter(item => settings && !settings.planStates?.[item.id])
  const plan = plans.find(item => 'plan:' + item.id === opened)
  const cards = (items: typeof plans) => items.map(plan => <PlanPluginCard key={plan.id}
    plan={plan} state={settings?.planStates?.[plan.id]} open={() => setOpened('plan:' + plan.id)} />)
  const sources = state.sources ?? []
  const multipleSources = sources.length > 1
  const fromFolder = <button type="button" className="cete_btn" onClick={() => void manage({ action: 'folder' })}>
    <Icon name="folder" size={15} />{t("Install from folder")}</button>
  return <div className="cete_extensions" aria-busy={busy}>
    <Tabs<PluginTab> look="line" label={t("Plugins")} value={tab} onChange={open} items={[{ id: 'installed', label: t("Installed") }, { id: 'market', label: t("Marketplace") },
      { id: 'skills', label: t("Skills") }, { id: 'services', label: t("MCP services") }]} />
    {busy && <div className="cete_hint" role="status"><span className="cete_spinner" /> {t("Working…")}</div>}
    {tab === 'market' && marketError && <Notice tone="warning">{t("Could not refresh the signed plugin catalog. Check the connection and retry.")}</Notice>}
    {problem && <Notice tone="error" onClose={() => setProblem('')}>{problem}{detail && <pre className="cete_service_output">{detail}</pre>}</Notice>}
    <fieldset className="cete_extensions" disabled={busy}>
    {view ? <PluginDetail name={view.manifest.name} mark={<PluginBadge name={view.manifest.name} />}
      summary={view.manifest.description[getLocale()]} back={reset} facts={[[t("Version"), view.manifest.version], [t("ID"), view.manifest.id]]}
      actions={<button type="button" className="cete_btn cete_btn_sm" onClick={async () => {
        setBusy(true)
        await loadViews({ id: view.manifest.id, install: !view.installed })
        setBusy(false)
        if (view.installed) reset()
        else setTab('installed')
      }}>{view.installed ? t("Uninstall") : t("Install")}</button>}>
      {view.installed && <PluginViews plan={view.manifest}>{null}</PluginViews>}
    </PluginDetail> : plan ? <PlanPluginDetail key={plan.id} plan={plan} state={settings?.planStates?.[plan.id]} back={reset} installed={() => setTab('installed')} />
      : state.preview ? <Plugin key={state.preview.id} plugin={state.preview} installed={state.plugins.find(p => p.id === state.preview!.id)} {...shared} back={reset} approve={async () => {
      const { id } = state.preview!
      if (await manage({ action: 'install', ticket: state.ticket! })) { setTab('installed'); setOpened(id) }
    }} /> : tab === 'skills' ? <SkillCenter {...props} /> : tab === 'services' ? draft ? <ServiceEditor initial={draft} bots={bots} manage={manage} close={reset}
      existing={state.servers.find(s => s.id === draft.id)} taken={state.servers.map(s => s.id)} /> :
      <SettingGroup title={t("Services")} note={t("Tools are visible only to granted agents. Each call requires approval.")} action={
        <button type="button" className="cete_btn cete_btn_primary" onClick={() => setDraft({ id: '', command: '', args: [] })}>
          <Icon name="plus" size={15} />{t("Add service")}</button>}>
        {state.servers.map(server => <SettingRow key={server.id} label={<><Icon name={'url' in server ? 'globe' : 'terminal'} size={15} />
          {server.id} <span className="cete_chip">{'url' in server ? 'HTTP' : 'stdio'}</span>
          {server.tools.some(tool => tool.uiResourceUri) && <span className="cete_chip">UI App</span>}</>}
          hint={<>{server.enabled ? t("On") : t("Disabled")} · {t("{count} tools", { count: server.selected.length })} ·
            {' '}{t("{count} agents", { count: server.roles.length })}{server.hasKey && ' · ' + t("System encryption")}<br />{endpoint(server)}</>}>
          <button type="button" className="cete_btn cete_btn_sm" onClick={() => change(server)}>{server.enabled ? t("Disable") : t("Enable")}</button>
          <button type="button" className="cete_btn cete_btn_sm" onClick={() => setDraft(server)}>{t("Manage")}</button>
        </SettingRow>)}
        {!busy && !state.servers.length && <Empty lead={<Icon name="wrench" size={21} />} title={t("No MCP services yet")}>
          {t("Connect a local program or remote service, then choose tools and agents.")}</Empty>}
      </SettingGroup> : tab === 'installed' ? harnessDraftState ? <HarnessEditor initial={harnessDraftState}
        existing={state.harnesses?.find(item => item.id === harnessDraftState.id)}
        taken={(state.harnesses ?? []).map(item => item.id)} manage={manage} close={reset} />
        : plugin ? <Plugin key={plugin.id} {...shared} plugin={plugin} back={reset} /> : <>
        {!!planPlugins.length && <SettingGroup title={t("Connect a plan")}>
          <PluginGrid>{cards(planPlugins)}</PluginGrid>
        </SettingGroup>}
        <SettingGroup title={t("External model engines (ACP)")} note={t("Connect other local model or coding engines via the standard ACP protocol. Enabled engines appear directly in the model list.")}
          action={<button type="button" className="cete_btn" onClick={() => setHarnessDraftState({ id: '', name: '', command: '', args: ['acp'] })}>
            <Icon name="plus" size={14} />{t("Add ACP engine")}</button>}>
          {(state.harnesses ?? []).map(harness => <SettingRow key={harness.id}
            label={<><Icon name="terminal" size={15} /> {harness.name} <span className="cete_chip">ACP</span></>}
            hint={<>{harness.enabled ? t("On") : t("Disabled")} · {t("{count} models", { count: harness.models.length })}
              {harness.hasKey && ' · ' + t("System encryption")}<br />{harnessCommand(harness)}</>}>
            <button type="button" className="cete_btn cete_btn_sm" onClick={() => toggleHarness(harness)}>{harness.enabled ? t("Disable") : t("Enable")}</button>
            <button type="button" className="cete_btn cete_btn_sm" onClick={() => void manage({ action: 'refresh-harness', id: harness.id })}>{t("Refresh")}</button>
            <button type="button" className="cete_btn cete_btn_sm" onClick={() => setHarnessDraftState(harness)}>{t("Manage")}</button>
          </SettingRow>)}
        </SettingGroup>
        <SettingGroup title={t("Your plugins")} action={state.plugins.length > 0 && fromFolder}>
          {state.plugins.length || views.some(item => item.installed) ? <PluginGrid>
            {viewCards(true)}
            {state.plugins.map(item => {
              const { name, description } = templateText(item)
              return <PluginCard key={item.id} mark={<PluginBadge name={name} icon={item.icon} />} name={name}
                summary={description ?? contents(item)} note={description && contents(item)} open={() => setOpened(item.id)} />
            })}
          </PluginGrid> : !busy && <div>
              <Empty lead={<Icon name="wrench" size={21} />} title={t("No plugins yet")}>{t("Plugins can bring model engines, skills, agents and MCP services.")}</Empty>
              <div className="cete_extension_actions" data-center="">
                <button type="button" className="cete_btn cete_btn_primary" onClick={() => open('market')}>{t("Browse marketplace")}</button>{fromFolder}
              </div>
            </div>}
        </SettingGroup>
      </> : <>
        <SettingGroup title={t("Available plugins")} note={t("Version and SHA-256 are checked after download. Review the manifest before installing.")}
          action={<button type="button" className="cete_icon_btn" title={t("Refresh")} aria-label={t("Refresh")} onClick={() => void manage({ action: 'market' })}><Icon name="refresh" /></button>}>
          {available.length || state.market?.length || views.some(item => !item.installed) ? <PluginGrid>
            {viewCards(false)}
            {cards(available)}
            {state.market?.map(item => {
              const current = state.plugins.find(plugin => plugin.id === item.id)?.version
              const update = current && newer(item.version, current)
              const source = multipleSources && (item.sourceId === 'official' ? t("Cete Official Market") : item.sourceName)
              const { name, description } = templateText(item)
              return <PluginCard key={(item.sourceId ?? 'official') + ':' + item.id} mark={<PluginBadge name={name} icon={item.icon} />} name={name}
                summary={description ?? t("Open to see what it contains.")} note={source}
                open={() => void manage({ action: 'download', id: item.id, sourceId: item.sourceId })}>
                {current && <span className="cete_chip" data-tone={update ? 'warn' : undefined}>{update ? t("Update available") : t("Installed")}</span>}
              </PluginCard>
            })}
          </PluginGrid> : !busy && <Empty>{t("No plugins available")}</Empty>}
        </SettingGroup>
        <SettingGroup title={t("Market sources")} note={t("Supports the official market, third-party HTTPS indexes, or local plugin folders.")}
          action={<div className="cete_extension_actions">
            <button type="button" className="cete_btn cete_btn_sm" onClick={() => void manage({ action: 'folder-source' })}>
              <Icon name="folder" size={14} />{t("Add local folder")}</button>
            <button type="button" className="cete_btn cete_btn_sm" onClick={() => setAddingSource(v => !v)}>
              <Icon name="plus" size={14} />{t("market::Add source")}</button>
          </div>}>
          {addingSource && <>
            <SettingRow label={t("Name")}>
              <input className="cete_input" value={sourceName} maxLength={60} placeholder={t("For example Team plugins")}
                onChange={e => setSourceName(e.target.value)} />
            </SettingRow>
            <SettingRow label={t("Index URL")} hint={t("Enter an HTTPS index.json URL or directory URL.")}>
              <input className="cete_input" value={sourceUrl} spellCheck={false} placeholder="https://example.com/market/index.json"
                onChange={e => setSourceUrl(e.target.value)} />
            </SettingRow>
            <div className="cete_extension_actions">
              <button type="button" className="cete_btn cete_btn_sm" onClick={() => setAddingSource(false)}>{t("Cancel")}</button>
              <button type="button" className="cete_btn cete_btn_sm cete_btn_primary" disabled={!sourceName.trim() || !sourceUrl.trim()} onClick={() => void addSource()}>
                {t("Add")}</button>
            </div>
          </>}
          {sources.map(source => <SettingRow key={source.id}
            label={<>{source.builtin ? t("Cete Official Market") : source.name}{' '}
              {source.builtin ? <span className="cete_chip">{t("Official")}</span>
                : !/^https:\/\//i.test(source.url) && <span className="cete_chip">{t("Local")}</span>}</>}
            hint={source.url}>
            {!source.builtin && <button type="button" className="cete_btn cete_btn_sm" onClick={() => void manage({ action: 'remove-source', id: source.id })}>
              {t("Remove")}</button>}
          </SettingRow>)}
        </SettingGroup>
      </>}
    </fieldset>
  </div>
}
