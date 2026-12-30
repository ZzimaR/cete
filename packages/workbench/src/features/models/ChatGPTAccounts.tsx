import { useRef, useState } from 'react'
import type { ChatGPTAction, ChatGPTFailure, ChatGPTState } from '@cete/contracts/desktop.ts'
import { Notice } from '../../components/ui/Notice.tsx'
import { MenuButton, MenuItem } from '../../components/ui/Menu.tsx'
import { Dialog } from '../../components/ui/Dialog.tsx'
import { Icon } from '../../components/ui/icons.tsx'
import { t } from '../../i18n/index.ts'
import { logos } from './logos.ts'
import { ProviderMark } from './ProviderMark.tsx'

const welcomeKey = 'cete.chatgpt.plan.acknowledged'

export function ChatGPTWelcome() {
  const [seen, setSeen] = useState(() => localStorage.getItem(welcomeKey) === '1')
  if (seen) return null
  const close = () => {
    localStorage.setItem(welcomeKey, '1')
    setSeen(true)
  }
  const title = t("You're using your ChatGPT plan")
  return <Dialog className="cete_provider_dialog cete_account_welcome" label={title} onClose={close}>
    <div className="cete_modal_body cete_plan_intro">
      <ProviderMark id="chatgpt" name="ChatGPT" />
      <strong>{title}</strong>
      <p>{t("With a ChatGPT model, eligible requests use the usage or credits in your plan. You can manage usage in ChatGPT settings.")}</p>
      <button type="button" className="cete_btn cete_btn_primary" data-autofocus onClick={close}>{t("Got it")}</button>
    </div>
  </Dialog>
}

type Problem = ChatGPTFailure | 'local' | 'disabled' | 'error'

export function chatGPTNote(problem: Problem) {
  return {
    local: t("Signed out locally. Remote revocation was not confirmed. Disconnect in ChatGPT settings."),
    disabled: t("Signed in without plan access. Reauthorize or choose a different provider."),
    storage: t("Could not read or save your ChatGPT sign-in. Check secure storage and file permissions."),
    authorization: t("Browser authorization did not complete. Sign in again and finish in your browser."),
    exchange: t("Could not get a ChatGPT access token. Check your connection and sign in again."),
    identity: t("Could not verify your ChatGPT account. Check your system clock and sign in again with the same account."),
    models: t("Signed in, but no models could be loaded. Check your plan access and try again."),
    error: t("Could not finish. Please try again."),
  }[problem]
}

/** Sign in, switch and sign out. The models follow the account that is in use. */
export function ChatGPTAccounts({ state, onManage }: { state?: ChatGPTState; onManage?: () => void }) {
  const [pending, setPending] = useState<ChatGPTAction>()
  const [notice, setNotice] = useState<Problem>()
  /** Counts the actions, so one that was given up cannot report its end over a newer one. */
  const turn = useRef(0)
  const accounts = state?.accounts ?? []
  async function run(action: ChatGPTAction) {
    const at = ++turn.current
    onManage?.()
    setPending(action)
    setNotice(undefined)
    const result = await window.ceteDesktop.chatGPT(action).catch(() => 'error' as const)
    if (at !== turn.current) return
    setPending(undefined)
    if (result !== 'ok') setNotice(result)
  }
  const cancel = () => {
    turn.current++
    setPending(undefined)
    void window.ceteDesktop.chatGPT({ kind: 'cancel' }).catch(() => {})
  }
  const problem = notice && <Notice tone={notice === 'local' || notice === 'disabled' ? 'warning' : 'error'}>{chatGPTNote(notice)}</Notice>
  const waiting = pending?.kind === 'login' && <div className="cete_plan_waiting" role="status">
    <span className="cete_spinner" /><span>{t("Finish signing in in your browser…")}</span>
    <button type="button" className="cete_btn cete_btn_sm" onClick={cancel}>{t("Cancel")}</button>
  </div>
  if (!accounts.length) return <div className="cete_plan_intro">
    <ProviderMark id="chatgpt" name="ChatGPT" />
    <strong>{t("Use your ChatGPT plan")}</strong>
    <p>{t("Use the usage or credits in your plan with Cete. No API key needed.")}</p>
    {problem}
    {waiting || <button type="button" className="cete_btn cete_btn_primary" data-oai-siwc-button="" onClick={() => void run({ kind: 'login' })}>
      <img src={logos.chatgpt!.dark} alt="" data-swap="" /><img src={logos.chatgpt!.light} alt="" data-dark="" />Continue with ChatGPT</button>}
    <small>{t("Your sign-in is encrypted by the system and stays on this computer.")}</small>
  </div>
  const active = state?.active
  return <div className="cete_accounts">
    <ul>{accounts.map(({ client, name, signedIn, direct }) => {
      const on = client === active && direct
      const label = name === 'ChatGPT' || accounts.some(other => other.client !== client && other.name === name)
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
