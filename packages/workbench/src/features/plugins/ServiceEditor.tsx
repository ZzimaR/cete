import { useState } from 'react'
import type { ExtensionAction, ExtensionDashboard, ServiceDraft, ServiceSummary } from '@cete/contracts/desktop.ts'
import type { PublicBotRecord } from '@cete/contracts/types.ts'
import { Notice } from '../../components/ui/Notice.tsx'
import { Tabs } from '../../components/ui/Tabs.tsx'
import { t } from '../../i18n/index.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { SettingGroup, SettingRow, Toggle } from '../settings/rows.tsx'
import { readServiceConfig, type ServiceConfig } from './serviceConfig.ts'

export type Manage = (action: ExtensionAction) => Promise<ExtensionDashboard | undefined>
const toggle = (ids: string[], id: string) => ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id]

export function ServiceEditor({ initial, bots, manage, close, existing, taken }: {
  initial: ServiceDraft
  bots: PublicBotRecord[]
  manage: Manage
  close: () => void
  taken: string[]
  existing?: ServiceSummary
}) {
  const [id, setId] = useState(initial.id)
  const [remote, setRemote] = useState('url' in initial)
  const [url, setUrl] = useState('url' in initial ? initial.url : '')
  const [command, setCommand] = useState('command' in initial ? initial.command : '')
  const [args, setArgs] = useState('args' in initial ? initial.args.join('\n') : '')
  const [key, setKey] = useState<string>()
  const [revealKey, setRevealKey] = useState(false)
  const savedNames = existing && 'command' in existing ? existing.env ?? [] : []
  const [variables, setVariables] = useState(() => ('command' in initial ? initial.env ?? [] : []).map(name => ({ name, value: '' })))
  const [pasted, setPasted] = useState<ServiceConfig[]>()
  const [pasteText, setPasteText] = useState('')
  const [roles, setRoles] = useState(existing?.roles ?? [])
  const [selection, setSelected] = useState(existing?.selected)
  const selected = selection ?? []
  const [result, setResult] = useState<{ server: ServiceSummary; ticket?: string } | undefined>(
    existing && initial === existing ? { server: existing } : undefined)
  const [confirm, setConfirm] = useState(false)
  const duplicate = !existing && taken.includes(id)
  const valid = !duplicate && /^[a-z][a-z0-9_]{0,19}$/.test(id)
  const env = variables.filter(item => item.name.trim())
  // Bind both saved and in-progress values to the program and arguments they were entered for.
  const editProgram = (program: string, parameters: string) => {
    if (program === command && parameters === args) return
    setCommand(program)
    setArgs(parameters)
    setVariables(items => items.map(({ name }) => ({ name, value: '' })))
    setResult(undefined)
  }
  const unchanged = existing && 'command' in existing && existing.command === command && existing.args.join('\n') === args
  const missing = !remote && env.some(item => !item.value && !(unchanged && savedNames.includes(item.name)))
  const probe = async () => {
    const draft: ServiceDraft = remote ? { id, url: url.trim() } : { id, command: command.trim(),
      args: args.split('\n').map(line => line.trim()).filter(Boolean), env: env.map(item => item.name.trim()) }
    const response = await manage({ action: 'test', draft, ...(remote ? { key }
      : { values: Object.fromEntries(env.map(item => [item.name.trim(), item.value])) }) })
    if (response?.tested && response.ticket) {
      const server = response.tested
      setResult({ server, ticket: response.ticket })
      // Only the first test of a new service selects all tools. Retests keep the current restrictions.
      setSelected(server.selected.filter(name => !selection || selection.includes(name)))
    } else setResult(undefined)
  }
  const fill = ({ draft, values, key }: ServiceConfig) => {
    if (!existing) { setId(draft.id); setSelected(undefined); setRoles([]) }
    setRemote('url' in draft)
    setUrl('url' in draft ? draft.url : '')
    setKey(key || undefined)
    setCommand('command' in draft ? draft.command : '')
    setArgs('command' in draft ? draft.args.join('\n') : '')
    setVariables(Object.entries(values).map(([name, value]) => ({ name, value })))
    setResult(undefined)
    setPasted(undefined)
    setPasteText('')
  }
  const change = (index: number, next: Partial<typeof variables[number]>) =>
    setVariables(variables.map((item, i) => i === index ? { ...item, ...next } : item))
  const save = async () => {
    if (!result) return
    const action: ExtensionAction = result.ticket ? { action: 'save', ticket: result.ticket, roles, selected }
      : { action: 'set', id, enabled: true, roles, selected }
    if (await manage(action)) close()
  }
  const savedKey = existing && 'url' in existing && existing.url === url && existing.hasKey
  return <>
    <SettingGroup title={existing ? t("Manage service") : t("Add service")} action={
      <button type="button" className="cete_btn cete_btn_sm" onClick={close}>{t("Back")}</button>}>
      <div className="cete_service_form" onInput={() => setResult(undefined)}>
        {!existing && <label>{t("Paste a configuration")}<textarea className="cete_textarea" spellCheck={false} value={pasteText}
          placeholder={'{ "mcpServers": { … } }'} onChange={e => {
            const raw = e.target.value
            setPasteText(raw)
            if (!raw.trim()) { setPasted(undefined); return }
            const found = readServiceConfig(raw)
            if (found.length === 1) fill(found[0]!)
            else setPasted(found)
          }} /></label>}
        {pasted && !pasted.length && <Notice tone="error">{t("No service found. Paste the JSON from the service's instructions.")}</Notice>}
        {pasted && pasted.length > 0 && <Notice actions={pasted.map(item => <button key={item.name} type="button" className="cete_btn cete_btn_sm"
          onClick={() => fill(item)}>{item.name}</button>)}>{t("This configuration has {count} services. Choose one.", { count: pasted.length })}</Notice>}
        <Tabs<'stdio' | 'http'> label={t("Connection")} kind="choice" value={remote ? 'http' : 'stdio'}
          onChange={method => { setRemote(method === 'http'); setResult(undefined); setKey(undefined) }}
          items={[{ id: 'stdio', label: t("Local program") + ' · stdio' }, { id: 'http', label: t("Remote service") + ' · HTTP' }]} />
        <label>{t("Service ID")}<input className="cete_input" value={id} disabled={!!existing} placeholder="word_count"
          onChange={e => setId(e.target.value)} maxLength={20} /></label>
        <small>{t("Start with a lowercase letter. Use lowercase letters, numbers and underscores.")}</small>
        {duplicate && <Notice tone="error">{t("That ID is in use. Manage the existing service first.")}</Notice>}
        {remote ? <>
          <label>{t("Service URL")}<input type="url" className="cete_input" placeholder="https://example.org/mcp" value={url}
            onChange={e => { setUrl(e.target.value); setKey(undefined) }} /></label>
          <label>{t("Access token (optional)")}<span className="cete_secret_wrap"><input type={revealKey ? 'text' : 'password'} autoComplete="off" className="cete_input"
            placeholder={savedKey ? t("Encrypted. Leave blank to reuse.") : 'Bearer'} value={key ?? ''} onChange={e => setKey(e.target.value || undefined)} />
            <button type="button" className="cete_icon_btn" aria-label={revealKey ? t("Hide key") : t("Show key")}
              onClick={() => setRevealKey(v => !v)}><Icon name={revealKey ? 'eyeOff' : 'eye'} size={15} /></button></span></label>
          {savedKey && <button type="button" className="cete_btn cete_btn_sm" onClick={() => { setKey(''); setResult(undefined) }}>
            {key === '' ? t("Token will be removed on save") : t("Remove token")}</button>}
        </> : <>
          <label>{t("Program name or full path")}<span><input className="cete_input" value={command} placeholder="npx"
            onChange={e => editProgram(e.target.value, args)} /><button type="button" className="cete_btn" onClick={async () => {
              const path = (await manage({ action: 'program' }))?.program
              if (path) editProgram(path, args)
            }}>{t("Browse")}</button></span></label>
          <label>{t("Arguments (one per line)")}<textarea className="cete_textarea" value={args} onChange={e => editProgram(command, e.target.value)} /></label>
          <fieldset className="cete_service_env">
            <legend>{t("Environment variables (optional, values are stored encrypted)")}</legend>
            {variables.map((item, index) => <div key={index}>
              <input className="cete_input" aria-label={t("Variable name")} placeholder="API_KEY" value={item.name} onChange={e => change(index, { name: e.target.value })} />
              <input className="cete_input" type="password" autoComplete="off" aria-label={t("Value of {name}", { name: item.name || t("Variable") })} value={item.value}
                placeholder={unchanged && savedNames.includes(item.name) ? t("Encrypted. Leave blank to reuse.") : t("Value")} onChange={e => change(index, { value: e.target.value })} />
              <button type="button" className="cete_icon_btn" aria-label={t("Remove")} title={t("Remove")}
                onClick={() => { setVariables(variables.filter((_, i) => i !== index)); setResult(undefined) }}><Icon name="close" size={14} /></button>
            </div>)}
            <button type="button" className="cete_btn cete_btn_sm" onClick={() => { setVariables([...variables, { name: '', value: '' }]); setResult(undefined) }}>
              <Icon name="plus" size={14} />{t("Add variable")}</button>
          </fieldset>
        </>}
        <Notice tone={remote ? 'info' : 'warning'} actions={<button type="button" className="cete_btn cete_btn_sm"
          disabled={!valid || missing || !(remote ? url : command).trim()} onClick={() => void probe()}>{t("Test connection")}</button>}>
          {remote ? t("Tokens are sent only to this endpoint. Redirects are blocked.") : t("Testing runs this program right away. The first time may include a download. It has no sandbox, so check that you trust the source.")}
        </Notice>
      </div>
    </SettingGroup>
    {result && <>
      <SettingGroup title={t("Tool access")} note={t("Up to 32 compatible tools are shown. Each call requires approval.")}>
        {result.server.tools.map(tool => <Toggle key={tool.name} label={tool.name} hint={tool.description}
          value={selected.includes(tool.name)} onChange={() => setSelected(toggle(selected, tool.name))} />)}
      </SettingGroup>
      <SettingGroup title={t("Grant access")} note={t("Only selected agents can see these tools.")}>
        {bots.map(bot => <Toggle key={bot.id} label={bot.name} value={roles.includes(bot.id)} onChange={() => setRoles(toggle(roles, bot.id))} />)}
        {!bots.length && <SettingRow label={t("Create an agent in Agent mode first.")} />}
      </SettingGroup>
      <div className="cete_extension_actions">
        <button type="button" className="cete_btn cete_btn_primary" disabled={!roles.length || !selected.length} onClick={() => void save()}>{t("Save and enable")}</button>
        {(!roles.length || !selected.length) && <span className="cete_hint">{t("Select at least 1 tool and authorize at least 1 agent.")}</span>}
      </div>
    </>}
    {existing && (confirm ? <Notice tone="warning" actions={<>
      <button type="button" className="cete_btn cete_btn_sm" onClick={() => setConfirm(false)}>{t("Cancel")}</button>
      <button type="button" className="cete_btn cete_btn_sm" onClick={async () => { if (await manage({ action: 'delete', id })) close() }}>{t("Delete")}</button>
    </>}>{t("Delete this service, its grants and stored keys?")}</Notice> :
      <button type="button" className="cete_btn" onClick={() => setConfirm(true)}>{t("Delete service")}</button>)}
  </>
}
