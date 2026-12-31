import { ChatGPTAccounts, chatGPTNote, ChatGPTWelcome } from './ChatGPTAccounts.tsx'
import { AntigravityConnect, antigravityFailureNote } from '../plugins/PlanPlugins.tsx'
import { updatePreferences } from '../../preferences/workbenchPreferences.ts'
import { Notice } from '../../components/ui/Notice.tsx'
import { Tabs } from '../../components/ui/Tabs.tsx'
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import type { DesktopSettings, SettingsPatch, TestConnectionResult } from '@cete/contracts/desktop.ts'
import {
  isBuiltInProvider,
  isChatModel,
  isCustomProviderId,
  isPluginProviderId,
  localProviders,
  normalizeProviderBaseUrl,
  official,
  officialModels,
  providers,
  suggestedModels,
  validModel,
  type BuiltInProviderId,
  type CustomProvider,
  type Protocol,
  type ProviderId,
} from '@cete/contracts/providers.ts'
import { harnessIdOf } from '@cete/contracts/plugins.ts'
import { effortNames, type Effort } from '@cete/contracts/reasoning.ts'
import { describeModel, type ModelOptions } from '@cete/contracts/model-options.ts'
import { t } from '../../i18n/index.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { Dialog, DialogHead } from '../../components/ui/Dialog.tsx'
import { modelLabel } from './modelLabels.ts'
import { connectedProviders, connectProvider, keyPages, keyProblem, providerName, testNote } from './connection.ts'
import { ProviderMark } from './ProviderMark.tsx'
import { ModelTuning, tokens } from './ModelTuning.tsx'
import { ManageUsage } from './ProviderUsage.tsx'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog.tsx'
import { MenuButton, MenuItem } from '../../components/ui/Menu.tsx'
import { Choice, SettingGroup, SettingRow, Switch, useReported } from '../settings/rows.tsx'
import type { DesktopState } from '../settings/useDesktopSettings.ts'
import { useConfigForm } from '../settings/useConfigForm.ts'
import type { ConfigPageForm } from '../settings/ConfigPage.tsx'

const builtInIds = Object.keys(providers) as BuiltInProviderId[]
const LONG_LIST = 8
const SHOWN = 200

/** The name shown for a model everywhere in the settings. */
function labelOf(settings: DesktopSettings, id: ProviderId, model: string) {
  const { own, listed } = describeModel(settings, id, model)
  return own.name ?? listed?.name ?? modelLabel(model)
}

/** Every model agents may use, below the provider it comes from. */
function ModelOptionList({ settings, chosen }: { settings: DesktopSettings; chosen: { provider: ProviderId; model: string } }) {
  const connected = connectedProviders(settings)
  // Models stay in the order the provider lists them. The chosen one is added only when it is missing.
  return (connected.includes(chosen.provider) ? connected : [chosen.provider, ...connected])
    .map(id => <optgroup key={id} label={providerName(id, settings.customProviders, settings.pluginHarnesses)}>
      {[...new Set([...(settings.enabledModels[id] ?? []), ...(id === chosen.provider ? [chosen.model] : [])])].map(model =>
        <option key={model} value={id + '\n' + model}>{labelOf(settings, id, model)}</option>)}
    </optgroup>)
}

/** Remembering and tidying up run without anyone watching, so a cheaper model often does. */
export function BackgroundModel({ settings, form }: { settings: DesktopSettings; form: ConfigPageForm }) {
  const { read, saveAll, saving, readOnly } = useConfigForm(form)
  const mode = read('backgroundModelMode')
  const chosen = { provider: read('backgroundProvider') as ProviderId, model: read('backgroundModel') }
  const own = mode === 'custom' && chosen.provider && chosen.model
  return <SettingRow label={t("Model for background learning")} hint={t("Tidies and checks memories. A cheaper model keeps usage low.")}>
    <select className="cete_input" aria-label={t("Background learning model")} disabled={saving || readOnly || mode === 'off'}
      value={mode === 'off' ? mode : own ? chosen.provider + '\n' + chosen.model : mode === 'dsh_default' ? mode : 'follow_bot'}
      onChange={event => {
        const [provider, model] = event.target.value.split('\n')
        void saveAll(model ? { backgroundModelMode: 'custom', backgroundProvider: provider, backgroundModel: model }
          : { backgroundModelMode: provider as 'follow_bot' | 'dsh_default', backgroundProvider: '', backgroundModel: '' })
      }}>
      {mode === 'off' && <option value="off">{t("Off")}</option>}
      <option value="follow_bot">{t("Same as the agent")}</option>
      <option value="dsh_default">{t("Use the default model")}</option>
      <ModelOptionList settings={settings} chosen={own ? chosen : settings} />
    </select>
  </SettingRow>
}

/** Default model first, then the providers it can come from. */
export function DesktopModels({ desktop }: { desktop: DesktopState }) {
  const report = useReported()
  const [dialog, setDialog] = useState<DialogView>()
  /** `edition` starts the model list over after a connection changed. */
  const [open, setOpen] = useState<{ id?: ProviderId; edition: number; fresh?: boolean }>({ edition: 0 })
  const providerList = useRef<HTMLDivElement>(null)
  // Everything is on one long page. Another provider starts at the top of its models, not where the last one was left.
  useLayoutEffect(() => {
    const list = providerList.current
    if (open.id && list && list.getBoundingClientRect().top < 0) list.scrollIntoView({ block: 'start' })
    // In a narrow window the providers are one row that scrolls sideways.
    const nav = list?.querySelector('nav'), row = nav?.querySelector<HTMLElement>('[aria-current]')
    if (nav && row) nav.scrollLeft = row.offsetLeft - (nav.clientWidth - row.offsetWidth) / 2
  }, [open.id, !desktop.settings])
  const { settings, busy } = desktop
  if (!settings) return null
  const save = (patch: SettingsPatch) => void report(desktop.save(patch))
  const connected = connectedProviders(settings)
  // A saved account can still be selected or signed in after the active account signs out.
  const listed: ProviderId[] = settings.chatGPT?.accounts.length && !connected.includes('chatgpt')
    ? [...connected, 'chatgpt'] : connected
  const { levels } = describeModel(settings, settings.provider, settings.model)
  const add = () => setDialog({ kind: 'choose' })
  const shown = [open.id, settings.provider].find(id => id && listed.includes(id)) ?? listed[0]
  const show = (id: ProviderId) => setOpen(last => ({ id, edition: last.edition }))
  const finish = (id: ProviderId, fresh = false) => {
    setDialog(undefined)
    setOpen(last => ({ id, fresh, edition: last.edition + 1 }))
  }
  return <>
    {connected.length > 0 && <SettingGroup title={t("Default model")} note={t("Used by agents without a model of their own. Their conversations are sent to that provider.")}>
      <SettingRow label={t("Model")}>
        <select className="cete_input" aria-label={t("Default model")} disabled={busy} value={settings.provider + '\n' + settings.model}
          onChange={event => {
            const [provider, model] = event.target.value.split('\n') as [ProviderId, string]
            save({ provider, model })
          }}>
          <ModelOptionList settings={settings} chosen={settings} />
        </select>
      </SettingRow>
      {levels.length > 0 && <Choice<Effort> menu label={t("Reasoning effort")} value={settings.reasoningEffort} disabled={busy}
        hint={t("Stronger reasoning can use more tokens and take longer.")}
        options={levels.map(id => [id, effortNames[id]])} onChange={reasoningEffort => save({ reasoningEffort })} />}
    </SettingGroup>}
    <SettingGroup title={t("Providers")} note={t("Connect several providers and give each agent a different model. Keys stay on this computer.")}
      action={shown && <button type="button" className="cete_btn" onClick={add}><Icon name="plus" size={14} />{t("Add provider")}</button>}>
      {shown ? <div className="cete_providers" ref={providerList} style={{ '--providers': listed.length } as CSSProperties}>
        <nav aria-label={t("Providers")}>{listed.map(id => {
            const name = providerName(id, settings.customProviders, settings.pluginHarnesses)
            const count = settings.enabledModels[id]?.length ?? 0
            return <button key={id} type="button" className="cete_provider_row" aria-current={id === shown || undefined}
              onClick={() => show(id)}>
              <ProviderMark id={id} name={name} url={settings.customProviders.find(item => item.id === id)?.baseUrl} />
              <span><strong>{name}</strong><small>{id === 'chatgpt' && !settings.chatGPT?.active ? t("No active account")
                : count === 1 ? t("1 model") : t("{count} models", { count })}
                {id === settings.provider && ' · ' + t("Default")}</small></span>
            </button>
          })}</nav>
        <ProviderPanel key={shown + open.edition} id={shown} fresh={open.fresh} settings={settings} setView={setDialog} onManage={() => show(shown)} />
      </div> : <div className="cete_provider_empty">
        <span>{t("No provider connected yet. Add an API key, or use Ollama or LM Studio on this computer.")}</span>
        <button type="button" className="cete_btn cete_btn_primary" onClick={add}>{t("Add provider")}</button>
      </div>}
    </SettingGroup>
    {dialog && <ProviderDialog settings={settings} view={dialog} setView={setDialog} onDone={finish} onClose={() => setDialog(undefined)} />}
    {!dialog && settings.chatGPT?.active && <ChatGPTWelcome />}
  </>
}

type DialogView =
  | { kind: 'choose' }
  /** Enter or replace the key of a built-in provider. */
  | { kind: 'key'; id: BuiltInProviderId; replace?: boolean }
  | { kind: 'custom'; id?: CustomProvider['id']; name?: string; url?: string; local?: boolean }

function ProviderDialog({ settings, view, setView, onDone, onClose }: {
  settings: DesktopSettings; view: DialogView; setView: (view: DialogView) => void
  onDone: (id: ProviderId, fresh?: boolean) => void; onClose: () => void
}) {
  const connected = connectedProviders(settings)
  const target = view.kind === 'choose' ? undefined : view.id
  useEffect(() => {
    if (target === 'chatgpt' && settings.chatGPT?.models.length) onDone('chatgpt')
    if (target === 'antigravity' && settings.antigravity?.connected && settings.antigravity.models.length) onDone('antigravity')
  }, [target, settings.chatGPT, settings.antigravity, onDone])
  const name = view.kind === 'choose' ? t("Add provider")
    : target ? providerName(target, settings.customProviders, settings.pluginHarnesses)
    : view.kind === 'custom' && view.name || t("Custom endpoint")
  // A new provider goes back to the choice. Changing a connection starts from the page behind.
  const back = view.kind === 'key' && !view.replace || view.kind === 'custom' && !view.id ? () => setView({ kind: 'choose' }) : undefined
  return <Dialog className="cete_provider_dialog" label={name} onClose={onClose}>
    <DialogHead title={name} onClose={onClose}>
      {back && <button type="button" className="cete_icon_btn" aria-label={t("Back")} onClick={back}><Icon name="arrowLeft" /></button>}
    </DialogHead>
    <div className="cete_modal_body" key={view.kind + (target ?? '')}>
      {view.kind === 'choose' && <ChooseProvider settings={settings} connected={connected} setView={setView} onPick={onDone} />}
      {target === 'chatgpt' && <ChatGPTAccounts state={settings.chatGPT} />}
      {target === 'antigravity' && <AntigravityConnect onConnected={() => onDone('antigravity')} />}
      {view.kind === 'key' && target !== 'chatgpt' && target !== 'antigravity' && <KeyForm id={view.id} replace={view.replace} onDone={fresh => onDone(view.id, fresh)} />}
      {view.kind === 'custom' && <CustomForm view={view} settings={settings} onDone={onDone} />}
    </div>
  </Dialog>
}

function ChooseProvider({ settings, connected, setView, onPick }: {
  settings: DesktopSettings; connected: readonly ProviderId[]; setView: (view: DialogView) => void
  onPick: (id: ProviderId) => void
}) {
  const tile = (key: string, name: string, note: string, done: boolean, pick: () => void) =>
    <button key={key} type="button" className="cete_provider_tile" onClick={pick}>
      {key === 'custom' ? <span className="cete_provider_mark" aria-hidden="true"><Icon name="globe" size={16} /></span> : <ProviderMark id={key} name={name} />}
      <span><strong>{name}</strong>{note && <small>{note}</small>}</span>
      {done && <Icon name="check" size={15} />}
    </button>
  const saved = (url: string) => settings.customProviders.find(item => item.baseUrl === url)
  return <>
    <section className="cete_provider_group">
      <h4>{t("Use an account")}</h4>
      <div>
        {tile('chatgpt', 'ChatGPT', settings.chatGPT?.accounts.length ? t("Manage account") : t("Sign in with the browser and use your plan"),
          connected.includes('chatgpt'), () => settings.chatGPT?.accounts.length ? onPick('chatgpt') : setView({ kind: 'key', id: 'chatgpt' }))}
        {tile('antigravity', 'Antigravity', settings.antigravity?.connected ? t("Using local Antigravity") : t("Use the account signed in to your local Antigravity CLI"),
          connected.includes('antigravity'), () => connected.includes('antigravity') ? onPick('antigravity') : setView({ kind: 'key', id: 'antigravity' }))}
      </div>
    </section>
    <section className="cete_provider_group">
      <h4>{t("Connect with an API key")}</h4>
      <div>{builtInIds.filter(id => id !== 'chatgpt' && id !== 'antigravity').map(id => tile(id, providerName(id), '', connected.includes(id),
        () => connected.includes(id) ? onPick(id) : setView({ kind: 'key', id })))}</div>
    </section>
    <section className="cete_provider_group">
      <h4>{t("Other options")}</h4>
      <div>
        {localProviders.map(item => {
          const existing = saved(item.url)
          return tile(item.id, item.name, t("Runs on this computer, no key needed"), Boolean(existing), () => existing ? onPick(existing.id)
            : setView({ kind: 'custom', name: item.name, url: item.url, local: true }))
        })}
        {tile('custom', t("Custom endpoint"), t("Company gateway or another compatible API"), false, () => setView({ kind: 'custom' }))}
      </div>
    </section>
  </>
}

function KeyForm({ id, replace, onDone }: { id: BuiltInProviderId; replace?: boolean; onDone: (fresh: boolean) => void }) {
  const [key, setKey] = useState('')
  const [reveal, setReveal] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const [untested, setUntested] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const problemId = useId()
  const connect = async (force = false) => {
    if (busy) return
    setBusy(true)
    setProblem('')
    setUntested(false)
    const result = await connectProvider(id, key, force, !replace)
    setBusy(false)
    if (!result.problem) return onDone(!replace)
    setProblem(result.problem)
    setUntested(Boolean(result.untested))
    input.current?.focus()
  }
  return <form className="cete_provider_form" onSubmit={event => { event.preventDefault(); void connect() }}>
    <label className="cete_field">
      <span className="cete_label">{t("API key")}
        <a href={keyPages[id]} target="_blank" rel="noreferrer">{t("Get a key")}<Icon name="external" size={12} /></a></span>
      <span className="cete_secret_wrap">
        <input ref={input} type={reveal ? 'text' : 'password'} className="cete_input" autoFocus autoComplete="off" spellCheck={false}
          placeholder={id === official ? 'sk-…' : t("Paste your API key")} aria-invalid={Boolean(problem)} aria-describedby={problem ? problemId : undefined}
          value={key} disabled={busy} onChange={event => { setKey(event.target.value); setProblem(''); setUntested(false) }} />
        <button type="button" className="cete_icon_btn" aria-label={reveal ? t("Hide key") : t("Show key")}
          onClick={() => setReveal(v => !v)}><Icon name={reveal ? 'eyeOff' : 'eye'} size={15} /></button>
      </span>
    </label>
    {problem && <Notice id={problemId} tone="error"
      actions={untested && <button type="button" className="cete_btn cete_btn_sm" onClick={() => void connect(true)}>{t("Save anyway")}</button>}>{problem}</Notice>}
    <div className="cete_provider_actions">
      <small>{t("Only sent to {host}", { host: new URL(providers[id].url).host })}</small>
      <button className="cete_btn cete_btn_primary" disabled={busy}>{busy ? t("Testing…") : replace ? t("Test and replace") : t("Test and connect")}</button>
    </div>
  </form>
}

function CustomForm({ view, settings, onDone }: {
  view: Extract<DialogView, { kind: 'custom' }>; settings: DesktopSettings; onDone: (id: ProviderId, fresh: boolean) => void
}) {
  const saved = settings.customProviders.find(item => item.id === view.id)
  const [name, setName] = useState(saved?.name ?? view.name ?? '')
  const [url, setUrl] = useState(saved?.baseUrl ?? view.url ?? '')
  const [protocol, setProtocol] = useState<Protocol>(saved?.protocol ?? 'openai')
  const [key, setKey] = useState('')
  const [revealKey, setRevealKey] = useState(false)
  const [model, setModel] = useState('')
  /** The endpoint has no model list, or could not be reached. */
  const [manual, setManual] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const change = (set: (value: string) => void) => (event: React.ChangeEvent<HTMLInputElement>) => { set(event.target.value); setProblem('') }

  const submit = async () => {
    const baseUrl = normalizeProviderBaseUrl(url)
    const apiKey = key.trim()
    const typed = model.trim()
    if (!name.trim()) return setProblem(t("Enter a provider name."))
    if (!baseUrl) return setProblem(t("Enter a valid http(s) base URL, e.g. https://api.example.com/v1"))
    if (keyProblem('custom:check', apiKey)) return setProblem(keyProblem('custom:check', apiKey))
    if (manual && !validModel('custom:check', typed)) return setProblem(t("Check the model ID"))
    setBusy(true)
    setProblem('')
    try {
      let effortCatalog: TestConnectionResult['effortCatalog']
      let models: string[] = []
      if (!manual) {
        const result: TestConnectionResult = await window.ceteDesktop.testConnection({
          provider: view.id, baseUrl, protocol, ...(apiKey ? { apiKey } : {}),
        }).catch(() => ({ status: 'failed' }))
        effortCatalog = result.effortCatalog ?? {}
        models = result.models ?? []
        if (result.status === 'rejected') return setProblem(testNote(result))
        if (result.status === 'failed') {
          setManual(!view.local)
          return setProblem(view.local ? t("Could not reach {name}. Make sure it is running and try again.", { name: view.name ?? name })
            : t("Could not reach this endpoint. Check the address, key and network, or enter a model ID and save."))
        }
        if (!models.length) {
          setManual(true)
          return setProblem(view.local ? t("Connected, but it has no models yet. Download one first, or enter a model ID.") : t("Connected, but this endpoint does not list its models. Enter a model ID."))
        }
      }
      // Editing the address keeps the models that were already chosen.
      const kept = view.id ? settings.enabledModels[view.id] ?? [] : []
      const enabled = kept.length ? [...new Set([...kept, ...(typed ? [typed] : [])])] : typed ? [typed] : suggestedModels(models)
      const chosen = enabled.length ? enabled : models.slice(0, 1)
      const next = await window.ceteDesktop.saveSettings({ upsertCustomProvider: {
        ...(view.id ? { id: view.id } : {}), name: name.trim(), baseUrl, protocol,
        model: saved && chosen.includes(saved.model) ? saved.model : chosen[0]!, enabled: chosen,
        ...(models.length ? { models, effortCatalog } : typed ? { models: [...new Set([...(view.id ? settings.providerModels[view.id] ?? [] : []), typed])] } : {}),
        ...(apiKey ? { apiKey } : {}),
      } })
      const id = view.id ?? next.customProviders.find(item => !settings.customProviders.some(old => old.id === item.id))?.id
      if (id) onDone(id, !view.id)
    } catch {
      setProblem(t("Could not save. Check the value and try again."))
    } finally { setBusy(false) }
  }

  const moved = saved && normalizeProviderBaseUrl(url) !== saved.baseUrl
  return <form className="cete_provider_form" onSubmit={event => { event.preventDefault(); if (!busy) void submit() }}>
    {!view.local && <label className="cete_field"><span className="cete_label">{t("Name")}</span>
      <input className="cete_input" autoFocus maxLength={60} value={name} disabled={busy} placeholder={t("For example, Company gateway")} onChange={change(setName)} /></label>}
    <label className="cete_field"><span className="cete_label">{t("Endpoint")}</span>
      <input className="cete_input" autoFocus={view.local} spellCheck={false} value={url} disabled={busy}
        placeholder={protocol === 'anthropic' ? 'https://api.example.com/anthropic' : 'https://api.example.com/v1'} onChange={change(setUrl)} /></label>
    {!view.local && <div className="cete_field"><span className="cete_label">{t("API format")}</span>
      <Tabs kind="choice" label={t("API format")} value={protocol} onChange={setProtocol} disabled={busy}
        items={[{ id: 'openai', label: t("OpenAI compatible") }, { id: 'anthropic', label: 'Anthropic' }]} /></div>}
    {!view.local && <label className="cete_field"><span className="cete_label">{t("API key (optional)")}</span>
      <span className="cete_secret_wrap">
        <input type={revealKey ? 'text' : 'password'} className="cete_input" autoComplete="off" spellCheck={false} value={key} disabled={busy}
          placeholder={view.id && settings.configuredProviders[view.id] ? moved ? t("The address changed, enter the key again") : t("Saved. Leave empty to keep it") : ''}
          onChange={change(setKey)} />
        <button type="button" className="cete_icon_btn" aria-label={revealKey ? t("Hide key") : t("Show key")}
          onClick={() => setRevealKey(v => !v)}><Icon name={revealKey ? 'eyeOff' : 'eye'} size={15} /></button>
      </span></label>}
    {manual && <label className="cete_field"><span className="cete_label">{t("Model ID")}</span>
      <input className="cete_input" spellCheck={false} maxLength={128} value={model} disabled={busy} onChange={change(setModel)} /></label>}
    {problem && <Notice tone="error">{problem}</Notice>}
    <div className="cete_provider_actions">
      {manual && <button type="button" className="cete_text_action" disabled={busy} onClick={() => { setManual(false); setProblem('') }}>{t("Fetch the list instead")}</button>}
      <span />
      <button className="cete_btn cete_btn_primary" disabled={busy}>{busy ? t("Testing…") : manual ? t("Save") : t("Test and connect")}</button>
    </div>
  </form>
}

type PanelProps = { id: ProviderId; settings: DesktopSettings; setView: (view: DialogView) => void }

/** One provider: how it is connected, and which of its models agents may use. */
function ProviderPanel({ fresh, onManage, ...props }: PanelProps & { fresh?: boolean; onManage: () => void }) {
  const { id, settings, setView } = props
  const bridge = window.ceteDesktop
  const [leaving, setLeaving] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  // Saves run one after another, so quick changes never overwrite each other.
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  const custom = settings.customProviders.find(item => item.id === id)
  const pluginHarness = isPluginProviderId(id)
    ? settings.pluginHarnesses?.find(item => item.id === harnessIdOf(id)) : undefined
  const name = providerName(id, settings.customProviders, settings.pluginHarnesses)
  const storage = settings.keyStorage[id]
  const heir = id === settings.provider ? connectedProviders(settings).find(other => other !== id) : undefined
  const heirModel = heir ? settings.enabledModels[heir]?.[0] : undefined
  const leave = async () => {
    setBusy(true)
    try {
      await queue.current
      if (id === 'antigravity') {
        await bridge.antigravity({ kind: 'disconnect' })
        updatePreferences({ antigravity: false })
        if (heir && heirModel) await bridge.saveSettings({ provider: heir, model: heirModel })
      } else if (pluginHarness) {
        await bridge.extensions({ action: 'set-harness', id: pluginHarness.id, enabled: false })
        if (heir && heirModel) await bridge.saveSettings({ provider: heir, model: heirModel })
      } else {
        await bridge.saveSettings({
          ...(isCustomProviderId(id) ? { deleteCustomProvider: id } : { updateProvider: { id, apiKey: '' } }),
          ...(heir && heirModel ? { provider: heir, model: heirModel } : {}),
        })
      }
    } catch { setProblem(t("Could not save. Try again.")) }
    setBusy(false)
    setLeaving(false)
  }
  const account = id === 'chatgpt'
  const ag = id === 'antigravity'
  const isPlugin = Boolean(pluginHarness)
  return <section className="cete_provider_panel" aria-label={name}>
    <header>
      <ProviderMark id={id} name={name} url={custom?.baseUrl} />
      <div><strong>{name}</strong><small>{account ? settings.chatGPT?.active ? t("Uses your ChatGPT plan") : t("Manage account")
        : ag ? t("Uses local Antigravity CLI")
        : isPlugin ? t("Plugin ACP model engine")
        : custom ? custom.baseUrl : storage === 'environment' ? t("Using a key from the environment.")
        : storage === 'session' ? t("The key is kept only until the app exits.") : new URL(providers[isBuiltInProvider(id) ? id : official].url).host}</small></div>
      {account ? settings.chatGPT?.active && <ManageUsage /> : (ag || isPlugin) ? <MenuButton label={t("Manage connection")}>{() => <>
        <MenuItem icon="trash" onClick={() => setLeaving(true)}>{isPlugin ? t("Disable engine") : t("Disconnect")}</MenuItem>
      </>}</MenuButton> : <MenuButton label={t("Manage connection")}>{() => <>
        <MenuItem icon="key" onClick={() => setView(custom ? { kind: 'custom', id: custom.id } : { kind: 'key', id: id as BuiltInProviderId, replace: true })}>
          {custom ? t("Edit connection") : t("Replace key")}</MenuItem>
        {storage !== 'environment' && <MenuItem icon="trash" onClick={() => setLeaving(true)}>{custom ? t("Delete") : t("Disconnect")}</MenuItem>}
      </>}</MenuButton>}
    </header>
    {problem && <Notice tone="error">{problem}</Notice>}
    {account && <ChatGPTAccounts state={settings.chatGPT} onManage={onManage} />}
    {ag && !settings.antigravity?.connected && <AntigravityConnect />}
    {(!account || settings.chatGPT?.active && settings.chatGPT.models.length > 0) && (!ag || settings.antigravity?.connected && settings.antigravity.models.length > 0) &&
      <ProviderModels key={account ? settings.chatGPT?.active : ag ? 'ag' : isPlugin ? id : undefined} {...props} fresh={fresh} queue={queue} onManage={onManage} />}
    {leaving && <ConfirmDialog busy={busy} title={custom ? t("Delete “{name}”?", { name }) : t("Disconnect “{name}”?", { name })}
      message={(heir && heirModel
        ? t("Agents using it need a new model. The default becomes {model} from {name}.", { name: providerName(heir, settings.customProviders, settings.pluginHarnesses), model: labelOf(settings, heir, heirModel) })
        : t("Agents using it need a new model.")) + (custom || ag || isPlugin ? '' : ' ' + t("The saved key is deleted too."))}
      confirmLabel={custom ? t("Delete") : t("short::Disconnect")} onConfirm={() => void leave()} onCancel={() => setLeaving(false)} />}
  </section>
}

/** Every change is saved at once. */
function ProviderModels({ id, fresh, settings, queue, onManage }: PanelProps & { fresh?: boolean; queue: React.RefObject<Promise<unknown>>; onManage: () => void }) {
  const bridge = window.ceteDesktop
  const [ticked, setTicked] = useState(() => settings.enabledModels[id] ?? [])
  const [query, setQuery] = useState('')
  const [notice, setNotice] = useState(() => fresh ? t("Connected. Turn on the models agents may use.") : '')
  const [busy, setBusy] = useState(false)
  const [tuning, setTuning] = useState<string>()
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  const current = id === settings.provider ? settings.model : undefined
  const listed = settings.providerModels[id] ?? []
  const [first] = useState(ticked)
  /** The account decides which models exist and in which order. */
  const account = id === 'chatgpt' ? settings.chatGPT : undefined
  const managedCatalog = Boolean(account || id === 'antigravity' || isPluginProviderId(id))
  useEffect(() => { if (managedCatalog) setTicked(settings.enabledModels[id] ?? []) }, [managedCatalog && listed.join('\n')])

  // Ticked models start on top. The order then stays put while ticking.
  const all = useMemo(() => {
    if (managedCatalog) return listed
    const known = [...new Set([...first, ...(id === official ? officialModels.map(item => item.id) : listed), ...ticked])]
    const rank = (model: string) => first.includes(model) ? 0 : isChatModel(model) ? 1 : 2
    return known.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
  }, [first, listed.join('\n'), ticked.join('\n'), managedCatalog])
  const needle = query.trim().toLowerCase()
  const label = (model: string) => labelOf(settings, id, model)
  const matches = all.filter(model => (model + ' ' + label(model)).toLowerCase().includes(needle))
  const typed = query.trim()
  /** Models that are not listed can be typed in. */
  const takesIds = id !== official && !managedCatalog
  const canAdd = typed && takesIds && !all.includes(typed) && validModel(id, typed)

  const store = (enabled: string[], models?: string[], effortCatalog?: TestConnectionResult['effortCatalog']) => {
    setTicked(enabled)
    queue.current = queue.current.then(() => bridge.saveSettings({ updateProvider: { id, enabled, ...(models ? { models, effortCatalog } : {}) } }))
      .catch(() => { if (alive.current) setNotice(t("Could not save. Try again.")) })
  }
  const toggle = (model: string) => {
    setNotice('')
    if (!ticked.includes(model)) return store([...ticked, model])
    if (ticked.length === 1) return setNotice(t("Keep at least one model. To stop using this provider, disconnect it."))
    store(ticked.filter(item => item !== model))
  }
  /** Saves for the open settings of a model. They tell whether it worked, so the window can say so. */
  const keep = (patch: SettingsPatch) => {
    const saved = queue.current.then(() => bridge.saveSettings(patch)).then(() => true, () => false)
    queue.current = saved
    return saved
  }
  const refresh = async () => {
    setBusy(true)
    setNotice('')
    if (account?.active) {
      onManage()
      const result = await bridge.chatGPT({ kind: 'select', client: account.active }).catch(() => 'error' as const)
      if (!alive.current) return
      setBusy(false)
      return setNotice(result === 'ok' ? t("Models updated.") : chatGPTNote(result))
    }
    if (id === 'antigravity') {
      const result = await bridge.antigravity({ kind: 'refresh' }).catch(() => ({ status: 'failed' as const }))
      if (!alive.current) return
      setBusy(false)
      return setNotice(result.status === 'ok' ? t("Models updated.") : antigravityFailureNote(result.status))
    }
    if (isPluginProviderId(id)) {
      const harnessId = harnessIdOf(id)
      const result = harnessId ? await bridge.extensions({ action: 'refresh-harness', id: harnessId }).catch(() => ({ error: 'Connection failed. Check the engine executable, arguments and sign-in state.' })) : { error: 'Unknown engine' }
      if (!alive.current) return
      setBusy(false)
      return setNotice(result.error ? t(result.error) : t("Models updated."))
    }
    const result: TestConnectionResult = await bridge.testConnection({ provider: id }).catch(() => ({ status: 'failed' }))
    if (!alive.current) return
    setBusy(false)
    if (!result.models?.length) return setNotice(testNote(result))
    store(ticked, [...new Set([...result.models, ...ticked])], result.effortCatalog ?? {})
    setNotice(t("List updated, {count} models.", { count: result.models.length }))
  }
  const shown = matches.slice(0, SHOWN)
  // Services that resell many makers name their models "maker/model".
  const maker = (model: string) => managedCatalog || first.includes(model) ? '' : model.split('/').length > 1 ? model.split('/')[0]! : t("Other models")
  const groups = [...new Set(shown.map(maker))]

  return <div className="cete_provider_models">
    <div className="cete_provider_bar">
      <strong>{t("Models")}</strong>
      <span title={t("{count} on, {total} in total", { count: ticked.length, total: all.length })}>{ticked.length} / {all.length}</span>
      {(all.length > LONG_LIST || takesIds) && <label className="cete_model_search">
        <Icon name="search" size={15} />
        <input type="search" value={query} spellCheck={false} maxLength={128}
          aria-label={takesIds ? t("Search or enter a model ID") : t("Search models")} placeholder={takesIds ? t("Search or enter a model ID") : t("Search models")} onChange={event => setQuery(event.target.value)}
          onKeyDown={event => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
            event.preventDefault()
            if (canAdd) { store([...ticked, typed], [...new Set([...listed, typed])]); setQuery('') }
          }} />
      </label>}
      <button type="button" className="cete_icon_btn" disabled={busy} data-busy={busy || undefined} title={t("Refresh models")} aria-label={t("Refresh models")}
        onClick={() => void refresh()}><Icon name="refresh" size={15} /></button>
    </div>
    <p className="cete_provider_note" role="status">{busy ? t("Fetching…") : notice}</p>
    {shown.length > 0 && <div className="cete_model_columns_head" aria-hidden="true"><span>{t("Context")}</span><span>{t("Effort")}</span></div>}
    <div className="cete_provider_list" role="group" aria-label={t("Models available to agents")}>
      {canAdd && <button type="button" className="cete_provider_add" onClick={() => {
        store([...ticked, typed], [...new Set([...listed, typed])])
        setQuery('')
      }}><Icon name="plus" size={15} /><span>{t("Add {model}", { model: typed })}</span></button>}
      {groups.map(group => <div key={group} role="group" aria-label={group || t("On")}>
        {group && groups.length > 1 && <h4>{group}</h4>}
        {shown.filter(model => maker(model) === group).map(model => {
          const { own, listed: known, levels, effort, window: size, fast } = describeModel(settings, id, model)
          return <div key={model} className="cete_model_entry" data-off={!isChatModel(model) || undefined}>
            <button type="button" title={known?.description ?? model} aria-label={t("Settings for {model}", { model: label(model) })} onClick={() => setTuning(model)}>
              <strong><span>{group && groups.length > 1 && !own.name && model.startsWith(group + '/') ? model.slice(group.length + 1) : label(model)}</span>
                {fast && own.fast && <Icon name="bolt" size={14} className="cete_fast_mark" />}
                {model === current && <em>{t("Default")}</em>}</strong>
              <span>{size ? tokens(size) : '–'}</span>
              <span>{levels.length ? effortNames[effort] : '–'}</span>
              <Icon name="sliders" size={16} />
            </button>
            <Switch label={label(model)} value={ticked.includes(model)} disabled={model === current} onChange={() => toggle(model)} />
          </div>
        })}
      </div>)}
      {!matches.length && !canAdd && <p>{t("No matching models")}</p>}
      {matches.length > SHOWN && <p>{t("{count} more. Search to find them.", { count: matches.length - SHOWN })}</p>}
    </div>
    {tuning && <ModelTuning id={id} model={tuning} label={label(tuning)} settings={settings} offered={ticked.includes(tuning)}
      onSave={(options: ModelOptions | null) => keep({ updateProvider: { id, options: { [tuning]: options } } })}
      onDefault={() => keep({ provider: id, model: tuning })} onClose={() => setTuning(undefined)} />}
  </div>
}
