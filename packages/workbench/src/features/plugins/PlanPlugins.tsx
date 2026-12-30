import { useState } from 'react'
import type { AntigravityStatus } from '@cete/contracts/desktop.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { Notice } from '../../components/ui/Notice.tsx'
import { t } from '../../i18n/index.ts'
import { updatePreferences } from '../../preferences/workbenchPreferences.ts'
import { ChatGPTAccounts } from '../models/ChatGPTAccounts.tsx'
import { keyPages } from '../models/connection.ts'
import { PlanLimits, readsPlans, usePlanUsage } from '../models/PlanUsage.tsx'
import { ProviderMark } from '../models/ProviderMark.tsx'
import { SettingGroup, SettingRow } from '../settings/rows.tsx'
import { useDesktopSettings } from '../settings/useDesktopSettings.ts'
import { PluginCard, PluginDetail } from './PluginCards.tsx'

/** The plans that come with Cete. Connecting one brings everything it offers, so nothing else has to be switched on. */
export type PlanPlugin = 'chatgpt' | 'antigravity'
export const planPlugins: PlanPlugin[] = ['chatgpt', 'antigravity']

const nameOf = (id: PlanPlugin) => id === 'chatgpt' ? 'ChatGPT' : 'Antigravity'
const summaryOf = (id: PlanPlugin) => id === 'antigravity'
  ? (readsPlans ? t("Connect Antigravity on this computer to chat with Gemini models and see what is left of your quota.") : t("Connect Antigravity on this computer to chat with Gemini models."))
  : readsPlans ? t("Chat with your ChatGPT plan and see what is left of it.") : t("Chat with your ChatGPT plan.")

function useConnected(id: PlanPlugin) {
  const { settings } = useDesktopSettings()
  return id === 'chatgpt' ? !!settings?.chatGPT?.active : Boolean(settings?.antigravity?.connected)
}

export function PlanPluginCard({ id, open }: { id: PlanPlugin; open: () => void }) {
  const connected = useConnected(id)
  return <PluginCard mark={<ProviderMark id={id} name={nameOf(id)} />} name={nameOf(id)} summary={summaryOf(id)} open={open}>
    <span className="cete_chip" data-tone={connected ? 'success' : undefined}>{connected ? t("Connected") : t("Not connected")}</span>
  </PluginCard>
}

export function antigravityFailureNote(status: Exclude<AntigravityStatus, 'ok'>) {
  switch (status) {
    case 'missing':
      return t("Antigravity CLI (agy) was not found on this computer. Download and install Antigravity, run agy once in your terminal to sign in with Google, then try again.")
    case 'unauthenticated':
      return t("Antigravity CLI was found, but you are not signed in yet. Run agy once in your terminal to sign in with Google, then retry.")
    case 'unsupported':
      return t("Automatic Antigravity CLI detection is not supported on this platform.")
    default:
      return t("Could not connect. Check that the Antigravity CLI is installed and signed in to Google, then try again.")
  }
}

/** Connects the locally installed Antigravity CLI (agy) so Cete can discover models and run ACP turns. */
export function AntigravityConnect({ onConnected }: { onConnected?: () => void }) {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<Exclude<AntigravityStatus, 'ok'>>()
  const connect = async () => {
    setBusy(true)
    setProblem(undefined)
    const result = await window.ceteDesktop.antigravity({ kind: 'connect' }).catch(() => ({ status: 'failed' as const }))
    setBusy(false)
    if (result.status === 'ok') {
      updatePreferences({ antigravity: true })
      onConnected?.()
    } else {
      setProblem(result.status)
    }
  }
  return <div className="cete_plan_intro">
    <ProviderMark id="antigravity" name="Antigravity" />
    <strong>{t("Connect Antigravity on this computer")}</strong>
    <p>{t("Install the Antigravity CLI (agy) on this computer and run agy once in your terminal to sign in with your Google account.")}</p>
    {problem && <Notice tone="error"
      actions={problem === 'missing' && <a className="cete_btn cete_btn_sm" href={keyPages.antigravity} target="_blank" rel="noreferrer">
        {t("Download Antigravity")}<Icon name="external" size={12} /></a>}>
      {antigravityFailureNote(problem)}
    </Notice>}
    <button type="button" className="cete_btn cete_btn_primary" disabled={busy} onClick={() => void connect()}>
      {busy && <span className="cete_spinner" />}{busy ? t("Connecting…") : problem ? t("Retry connection") : t("Connect Antigravity")}</button>
    <a className="cete_usage_link" href={keyPages.antigravity} target="_blank" rel="noreferrer">
      {t("Not installed yet? Download Antigravity CLI")}<Icon name="external" size={12} />
    </a>
  </div>
}

function CurrentLimits({ id }: { id: PlanPlugin }) {
  const source = id === 'chatgpt' ? 'codex' : id
  return <SettingGroup title={t("What is left")}><div className="cete_set_block"><PlanLimits source={source} rows={usePlanUsage(source)} /></div></SettingGroup>
}

export function PlanPluginDetail({ id, back }: { id: PlanPlugin; back: () => void }) {
  const connected = useConnected(id)
  const { settings } = useDesktopSettings()
  const [busy, setBusy] = useState(false)
  const chatGPT = id === 'chatgpt'
  const disconnect = async () => {
    setBusy(true)
    await window.ceteDesktop.antigravity({ kind: 'disconnect' }).catch(() => {})
    updatePreferences({ antigravity: false })
    setBusy(false)
  }
  return <PluginDetail mark={<ProviderMark id={id} name={nameOf(id)} />} name={nameOf(id)} summary={summaryOf(id)} back={back}
    actions={connected && !chatGPT && <button type="button" className="cete_btn cete_btn_sm" disabled={busy} onClick={() => void disconnect()}>{t("Disconnect")}</button>}
    facts={[
      [t("Status"), connected ? t("Connected") : t("Not connected")], [t("Source"), t("Built into Cete")],
      [t("Sign-in"), chatGPT ? t("Browser sign-in") : t("Antigravity on this computer")], [t("System"), 'Windows · macOS · Linux'],
    ]}>
    {chatGPT ? <SettingGroup title={t("Account")}><ChatGPTAccounts state={settings?.chatGPT} /></SettingGroup>
      : !connected && <SettingGroup title={t("Account")}><AntigravityConnect /></SettingGroup>}
    {connected && readsPlans && <CurrentLimits id={id} />}
    <SettingGroup title={t("What you get")}>
      <SettingRow label={t("Model")} hint={chatGPT ? t("ChatGPT models appear in the model list. Requests use the limits or credits of your plan.")
        : t("Gemini and other models offered by Antigravity appear in the model list and run through the official local agy ACP protocol.")} />
      {readsPlans && <SettingRow label={t("quota::Limits")} hint={t("Shown as a water level on the provider icon in the model picker, under Usage and budgets, and in the tray overview. Hover to see each group's limits.")
        + (chatGPT ? t(" The numbers come from the Codex app on this computer, so sign in to the same account there.") : '')} />}
      <SettingRow label={t("Privacy")} hint={chatGPT
        ? t("Your sign-in is encrypted by the system and stays on this computer.") + (readsPlans ? t("Only the officially signed local app is run to read the limits. No conversation is sent, and its settings stay as they are.") : '')
        : t("Only the officially signed local Antigravity CLI is run. Credentials stay in the Antigravity client and are never read or stored by Cete.")} />
    </SettingGroup>
  </PluginDetail>
}
