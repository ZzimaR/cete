import { PluginViews } from './PluginViews.tsx'
import { useState } from 'react'
import type { PlanState, PlanResult } from '@cete/contracts/desktop.ts'
import { planConnected, type PlanManifest } from '@cete/contracts/plans.ts'
import { planText } from '../models/planText.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { Notice } from '../../components/ui/Notice.tsx'
import { t } from '../../i18n/index.ts'
import { PlanAccounts, planNote } from '../models/PlanAccounts.tsx'
import { PlanLimits, readsPlans, usePlanUsage } from '../models/PlanUsage.tsx'
import { ProviderMark } from '../models/ProviderMark.tsx'
import { SettingGroup, SettingRow } from '../settings/rows.tsx'
import { PluginCard, PluginDetail } from './PluginCards.tsx'

function summary(plan: PlanManifest) {
  return planText(plan, readsPlans ? 'summary' : 'short')
}

type PlanProps = { plan: PlanManifest; state?: PlanState }

export function PlanPluginCard({ plan, state, open }: PlanProps & { open: () => void }) {
  const { id } = plan
  const connected = planConnected(state)
  return <PluginCard mark={<ProviderMark id={id} name={plan.name} />} name={plan.name} summary={summary(plan)} open={open}>
    <span className="cete_chip" data-tone={connected ? 'success' : undefined}>{!state ? plan.version : connected ? t("Connected") : t("Not connected")}</span>
  </PluginCard>
}

export function LocalConnect({ plan, onConnected }: { plan: PlanManifest; onConnected?: () => void }) {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<Exclude<PlanResult, 'ok'>>()
  const connect = async () => {
    setBusy(true)
    setProblem(undefined)
    const result = await window.ceteDesktop.plan(plan.id, { kind: 'connect' }).catch(() => 'failed' as const)
    setBusy(false)
    if (result === 'ok') onConnected?.()
    else setProblem(result)
  }
  return <div className="cete_plan_intro">
    <ProviderMark id={plan.id} name={plan.name} />
    <strong>{planText(plan, 'title')}</strong>
    <p>{planText(plan, 'setup')}</p>
    {problem && <Notice tone="error"
      actions={problem === 'missing' && <a className="cete_btn cete_btn_sm" href={plan.link} target="_blank" rel="noreferrer">
        {planText(plan, 'download')}<Icon name="external" size={12} /></a>}>
      {planNote(plan, problem)}
    </Notice>}
    <button type="button" className="cete_btn cete_btn_primary" disabled={busy} onClick={() => void connect()}>
      {busy && <span className="cete_spinner" />}{busy ? t("Connecting…") : problem ? t("Retry connection") : planText(plan, 'connect')}</button>
    <a className="cete_usage_link" href={plan.link} target="_blank" rel="noreferrer">
      {planText(plan, 'downloadHint')}<Icon name="external" size={12} />
    </a>
  </div>
}

function CurrentLimits({ source }: { source: string }) {
  return <SettingGroup title={t("What is left")}><div className="cete_set_block"><PlanLimits source={source} rows={usePlanUsage(source)} /></div></SettingGroup>
}

export function PlanPluginDetail({ plan, state, back, installed }: PlanProps & { back: () => void; installed: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const { id, version } = plan
  const connected = planConnected(state)
  const account = plan.mode === 'account'
  const change = async (kind: 'install' | 'uninstall' | 'disconnect') => {
    setBusy(true)
    const result = await window.ceteDesktop.plan(id, { kind }).catch(() => 'failed')
    setError(result !== 'ok')
    setBusy(false)
    if (result === 'ok' && kind === 'uninstall') back()
    if (result === 'ok' && kind === 'install') installed()
  }
  const details = <>
    {state && (account ? <SettingGroup title={t("Account")}><PlanAccounts plan={plan} state={state} /></SettingGroup>
      : !connected && <SettingGroup title={t("Account")}><LocalConnect plan={plan} /></SettingGroup>)}
    {connected && readsPlans && <CurrentLimits source={plan.quotaSource} />}
    <SettingGroup title={t("What you get")}>
      <SettingRow label={t("Model")} hint={planText(plan, 'modelInfo')} />
      {readsPlans && <SettingRow label={t("quota::Limits")} hint={t("View limits in the model picker, under Usage and budgets, and in the tray overview.") + planText(plan, 'limitNote')} />}
      <SettingRow label={t("Privacy")} hint={planText(plan, 'privacy') || t("Your sign-in is encrypted by the system and stays on this computer.")} />
    </SettingGroup>
  </>
  return <PluginDetail mark={<ProviderMark id={id} name={plan.name} />} name={plan.name} summary={summary(plan)} back={back}
    actions={!state ? <button type="button" className="cete_btn cete_btn_sm cete_btn_primary" disabled={busy} onClick={() => void change('install')}>{t("Install")}</button>
      : connected && !account
      ? <button type="button" className="cete_btn cete_btn_sm" disabled={busy} onClick={() => void change('disconnect')}>{t("Disconnect")}</button>
      : !connected && !state?.accounts?.some(item => item.signedIn) && <button type="button" className="cete_btn cete_btn_sm cete_btn_danger" disabled={busy} onClick={() => void change('uninstall')}>{t("Uninstall")}</button>}
    facts={[
      [t("Status"), !state ? t("Available") : connected ? t("Connected") : t("Not connected")], [t("Version"), version],
      [t("Sign-in"), account ? t("Browser sign-in") : planText(plan, 'signIn')], [t("System"), 'Windows · macOS · Linux'],
    ]}>
    {error && <Notice tone="error">{t("Could not finish. Please try again.")}</Notice>}
    {!state && <p className="cete_hint">{t("Downloads a signed package. Its backend can run a local client and manage this plan’s sign-in.")}</p>}
    {state && plan.views?.length ? <PluginViews plan={plan} state={state}>{details}</PluginViews> : details}
  </PluginDetail>
}
