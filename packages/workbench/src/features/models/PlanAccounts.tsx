import { useRef, useState } from 'react'
import type { AccountAction, PlanResult, PlanState } from '@cete/contracts/desktop.ts'
import { Notice } from '../../components/ui/Notice.tsx'
import { MenuButton, MenuItem } from '../../components/ui/Menu.tsx'
import { Dialog } from '../../components/ui/Dialog.tsx'
import { Icon } from '../../components/ui/icons.tsx'
import { t } from '../../i18n/index.ts'
import type { PlanManifest } from '@cete/contracts/plans.ts'
import { planText } from './planText.ts'
import { ProviderMark } from './ProviderMark.tsx'

export function PlanWelcome({ plan }: { plan: PlanManifest }) {
  const welcomeKey = 'cete.' + plan.id + '.plan.acknowledged'
  const [seen, setSeen] = useState(() => localStorage.getItem(welcomeKey) === '1')
  if (seen || !plan.copy.welcome) return null
  const close = () => {
    localStorage.setItem(welcomeKey, '1')
    setSeen(true)
  }
  const title = planText(plan, 'welcomeTitle')
  return <Dialog className="cete_provider_dialog cete_account_welcome" label={title} onClose={close}>
    <div className="cete_modal_body cete_plan_intro">
      <ProviderMark id={plan.id} name={plan.name} />
      <strong>{title}</strong>
      <p>{planText(plan, 'welcome')}</p>
      <button type="button" className="cete_btn cete_btn_primary" data-autofocus onClick={close}>{t("Got it")}</button>
    </div>
  </Dialog>
}

type Problem = Exclude<PlanResult, 'ok'>

export function planNote(plan: PlanManifest | undefined, problem: Problem) {
  return planText(plan, problem) || ({
    disabled: t("Signed in without plan access. Reauthorize or choose a different provider."),
    authorization: t("Browser authorization did not complete. Sign in again and finish in your browser."),
    models: t("Signed in, but no models could be loaded. Check your plan access and try again."),
  } as Partial<Record<Problem, string>>)[problem] || t("Could not finish. Please try again.")
}

/** Sign in, switch and sign out. The models follow the account that is in use. */
export function PlanAccounts({ plan, state, onManage }: { plan: PlanManifest; state?: PlanState; onManage?: () => void }) {
  const [pending, setPending] = useState<AccountAction>()
  const [notice, setNotice] = useState<Problem>()
  /** Counts the actions, so one that was given up cannot report its end over a newer one. */
  const turn = useRef(0)
  const accounts = state?.accounts ?? []
  async function run(action: AccountAction) {
    const at = ++turn.current
    onManage?.()
    setPending(action)
    setNotice(undefined)
    const result = await window.ceteDesktop.plan(plan.id, action).catch(() => 'error' as const)
    if (at !== turn.current) return
    setPending(undefined)
    if (result !== 'ok') setNotice(result)
  }
  const cancel = () => {
    turn.current++
    setPending(undefined)
    void window.ceteDesktop.plan(plan.id, { kind: 'cancel' }).catch(() => {})
  }
  const problem = notice && <Notice tone={notice === 'local' || notice === 'disabled' ? 'warning' : 'error'}>{planNote(plan, notice)}</Notice>
  const waiting = pending?.kind === 'login' && <div className="cete_plan_waiting" role="status">
    <span className="cete_spinner" /><span>{t("Finish signing in in your browser…")}</span>
    <button type="button" className="cete_btn cete_btn_sm" onClick={cancel}>{t("Cancel")}</button>
  </div>
  if (!accounts.length) return <div className="cete_plan_intro">
    <ProviderMark id={plan.id} name={plan.name} />
    <strong>{planText(plan, 'title')}</strong>
    <p>{t("Use the usage or credits in your plan with Cete. No API key needed.")}</p>
    {problem}
    {waiting || <button type="button" className="cete_btn cete_btn_primary" data-plan-sign-in="" onClick={() => void run({ kind: 'login' })}>
      {plan.logo && <><img src={plan.logo.dark ?? plan.logo.light} alt="" data-swap="" /><img src={plan.logo.light} alt="" data-dark="" /></>}
      {planText(plan, 'button') || t("Sign in")}</button>}
    <small>{t("Your sign-in is encrypted by the system and stays on this computer.")}</small>
  </div>
  const active = state?.active
  return <div className="cete_accounts">
    <ul>{accounts.map(({ client, name, signedIn, direct }) => {
      const on = client === active && direct
      const label = name === plan.name || accounts.some(other => other.client !== client && other.name === name)
        ? name + ' · ' + client.slice(-6) : name
      const login = () => void run({ kind: 'login', client })
      const [title, act] = signedIn && direct ? [t("Switch"), () => void run({ kind: 'select', client })] as const
        : [signedIn ? t("Reauthorize") : t("Sign in"), login] as const
      return <li className="cete_account" key={client} role="group" aria-label={label} data-on={on || undefined}>
        <i aria-hidden="true">{[...label][0]?.toUpperCase()}</i>
        <span><strong title={label}>{label}</strong>
          <small>{on ? t("Active") : !signedIn ? t("Signed out") : direct ? t("Signed in") : t("Plan access not granted")}</small>
        </span>
        {!on && <button className="cete_btn cete_btn_sm" disabled={!!pending} type="button" onClick={act}>{title}</button>}
        {signedIn && <MenuButton label={t("Manage account")} disabled={!!pending}>{() => <>
          {direct && <MenuItem icon="refresh" onClick={login}>{t("Reauthorize")}</MenuItem>}
          <MenuItem icon="close" onClick={() => void run({ kind: 'logout', client })}>{t("Sign out")}</MenuItem>
        </>}</MenuButton>}
      </li>
    })}</ul>
    {waiting || <button type="button" className="cete_text_action" disabled={!!pending} onClick={() => void run({ kind: 'login' })}>
      <Icon name="plus" size={14} />{t("Add another account")}</button>}
    {problem}
  </div>
}
