import { useState } from 'react'
import type { HarnessDraft, PluginHarnessState } from '@cete/contracts/plugins.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { Notice } from '../../components/ui/Notice.tsx'
import { t } from '../../i18n/index.ts'
import { SettingGroup, SettingRow } from '../settings/rows.tsx'
import type { Manage } from './ServiceEditor.tsx'

/** Configure, test via ACP handshake, and enable a declarative plugin model engine. */
export function HarnessEditor({ initial, existing, taken, manage, close }: {
  initial: HarnessDraft
  existing?: PluginHarnessState
  taken: string[]
  manage: Manage
  close: () => void
}) {
  const [id, setId] = useState(initial.id)
  const [name, setName] = useState(initial.name)
  const [command, setCommand] = useState(initial.command)
  const [argsText, setArgsText] = useState(initial.args.join(' '))
  const [envText, setEnvText] = useState((initial.env ?? []).join(', '))
  const [values, setValues] = useState<Record<string, string>>({})
  const [ticket, setTicket] = useState('')
  const [tested, setTested] = useState<PluginHarnessState>()
  const [problem, setProblem] = useState('')

  const envNames = envText.split(/[\s,]+/).map(s => s.trim()).filter(Boolean)
  const parsedArgs = argsText.trim() ? argsText.trim().split(/\s+/) : []
  const draft: HarnessDraft = {
    id: id.trim(),
    name: name.trim(),
    command: command.trim(),
    args: parsedArgs,
    ...(envNames.length ? { env: envNames } : {}),
    ...(initial.description ? { description: initial.description } : {}),
    ...(initial.installUrl ? { installUrl: initial.installUrl } : {}),
    ...(initial.loginHint ? { loginHint: initial.loginHint } : {}),
  }

  const pickProgram = async () => {
    const res = await manage({ action: 'program' })
    if (res?.program) { setCommand(res.program); setTested(undefined); setTicket('') }
  }

  const test = async () => {
    setProblem('')
    if (!/^[a-z][a-z0-9_]{0,19}$/.test(draft.id)) {
      setProblem(t("ID must start with a lowercase letter and contain only lowercase letters, digits and underscores."))
      return
    }
    if (!existing && taken.includes(draft.id)) {
      setProblem(t("This engine ID is already in use. Choose another ID."))
      return
    }
    if (!draft.name) { setProblem(t("Enter a name for this engine.")); return }
    if (!draft.command) { setProblem(t("Enter a command name or full executable path.")); return }
    const res = await manage({ action: 'test-harness', draft, ...(envNames.length ? { values } : {}) })
    if (res?.testedHarness && res.ticket) {
      setTested(res.testedHarness)
      setTicket(res.ticket)
    }
  }

  const save = async () => {
    if (!ticket) return
    if (await manage({ action: 'save-harness', ticket })) close()
  }

  return <SettingGroup title={existing ? t("Manage model engine") : t("Connect ACP model engine")}
    note={t("Connect a local model engine over standard ACP. After testing, discovered models appear in the model list.")}>
    {problem && <Notice tone="error" onClose={() => setProblem('')}>{problem}</Notice>}
    {(initial.loginHint || initial.installUrl) && <Notice tone="info" actions={initial.installUrl ?
      <a className="cete_btn cete_btn_sm" href={initial.installUrl} target="_blank" rel="noreferrer">
        <Icon name="external" size={13} />{t("Install guide")}
      </a> : undefined}>
      {initial.loginHint || t("If this engine is not installed yet, follow its official installation guide first.")}
    </Notice>}
    <SettingRow label={t("ID")} hint={t("Lowercase identifier used as provider ID (plugin:<id>).")}>
      <input className="cete_input" value={id} disabled={Boolean(existing)} spellCheck={false} placeholder="claude_acp"
        onChange={e => { setId(e.target.value); setTested(undefined); setTicket('') }} />
    </SettingRow>
    <SettingRow label={t("Name")}>
      <input className="cete_input" value={name} maxLength={60} placeholder="Claude ACP"
        onChange={e => { setName(e.target.value); setTested(undefined); setTicket('') }} />
    </SettingRow>
    <SettingRow label={t("Command or executable path")} hint={t("For example opencode, claude-acp, or a full executable path.")}>
      <div className="cete_extension_actions">
        <input className="cete_input" value={command} spellCheck={false} placeholder="opencode"
          onChange={e => { setCommand(e.target.value); setTested(undefined); setTicket('') }} />
        <button type="button" className="cete_btn" onClick={() => void pickProgram()}>{t("Browse…")}</button>
      </div>
    </SettingRow>
    <SettingRow label={t("Arguments")} hint={t("Space-separated arguments, for example acp.")}>
      <input className="cete_input" value={argsText} spellCheck={false} placeholder="acp"
        onChange={e => { setArgsText(e.target.value); setTested(undefined); setTicket('') }} />
    </SettingRow>
    <SettingRow label={t("Environment variables (optional)")} hint={t("Comma-separated names. Values are OS-encrypted and passed only to this engine.")}>
      <input className="cete_input" value={envText} spellCheck={false} placeholder="API_KEY"
        onChange={e => { setEnvText(e.target.value); setTested(undefined); setTicket('') }} />
    </SettingRow>
    {envNames.map(varName => <SettingRow key={varName} label={varName}>
      <input className="cete_input" type="password" autoComplete="off" spellCheck={false}
        placeholder={existing?.hasKey ? t("Saved. Leave empty to keep it") : t("Enter value")}
        value={values[varName] ?? ''}
        onChange={e => { setValues(prev => ({ ...prev, [varName]: e.target.value })); setTested(undefined); setTicket('') }} />
    </SettingRow>)}
    {tested && <Notice tone="success" title={t("Connected — discovered {count} models", { count: tested.models.length })}>
      {tested.models.slice(0, 8).map(m => m.name).join(' · ')}{tested.models.length > 8 ? ' …' : ''}
    </Notice>}
    <div className="cete_extension_actions">
      <button type="button" className="cete_btn" onClick={close}>{t("Cancel")}</button>
      <button type="button" className="cete_btn" onClick={() => void test()}>
        <Icon name="refresh" size={14} />{t("Test connection")}</button>
      <button type="button" className="cete_btn cete_btn_primary" disabled={!ticket} onClick={() => void save()}>
        {t("Save and enable")}</button>
      {existing && <button type="button" className="cete_btn cete_btn_danger" onClick={async () => {
        if (await manage({ action: 'delete-harness', id: existing.id })) close()
      }}>{t("Delete")}</button>}
    </div>
  </SettingGroup>
}
