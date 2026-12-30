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
  const title = t("正在使用你的 ChatGPT 方案")
  return <Dialog className="cete_provider_dialog cete_account_welcome" label={title} onClose={close}>
    <div className="cete_modal_body cete_plan_intro">
      <ProviderMark id="chatgpt" name="ChatGPT" />
      <strong>{title}</strong>
      <p>{t("选用 ChatGPT 模型时，符合条件的请求会使用方案里的额度或积分。你可以在 ChatGPT 设置中管理用量。")}</p>
      <button type="button" className="cete_btn cete_btn_primary" data-autofocus onClick={close}>{t("知道了")}</button>
    </div>
  </Dialog>
}

type Problem = ChatGPTFailure | 'local' | 'disabled' | 'error'

export function chatGPTNote(problem: Problem) {
  return {
    local: t("已在本机退出。远端撤销未确认，可在 ChatGPT 设置中断开连接。"),
    disabled: t("已登录，尚未允许使用 ChatGPT 方案。可重新授权或使用其他服务商。"),
    storage: t("无法读取或保存 ChatGPT 登录信息。请检查系统密钥存储和文件权限。"),
    authorization: t("未收到有效的浏览器授权。请重新登录并在浏览器中完成授权。"),
    exchange: t("无法获取 ChatGPT 访问令牌。请检查网络后重新登录。"),
    identity: t("无法验证 ChatGPT 账号。请检查系统时间，并用同一账号重新登录。"),
    models: t("已登录，但未能加载可用模型。请检查方案权限后重试。"),
    error: t("操作未完成，请重试。"),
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
    <span className="cete_spinner" /><span>{t("请在浏览器中完成授权…")}</span>
    <button type="button" className="cete_btn cete_btn_sm" onClick={cancel}>{t("取消")}</button>
  </div>
  if (!accounts.length) return <div className="cete_plan_intro">
    <ProviderMark id="chatgpt" name="ChatGPT" />
    <strong>{t("使用你的 ChatGPT 方案")}</strong>
    <p>{t("在 Cete 中使用方案包含的额度或积分，不需要 API 密钥。")}</p>
    {problem}
    {waiting || <button type="button" className="cete_btn cete_btn_primary" data-oai-siwc-button="" onClick={() => void run({ kind: 'login' })}>
      <img src={logos.chatgpt!.dark} alt="" data-swap="" /><img src={logos.chatgpt!.light} alt="" data-dark="" />Continue with ChatGPT</button>}
    <small>{t("登录信息由系统加密，只保存在这台电脑上。")}</small>
  </div>
  const active = state?.active
  return <div className="cete_accounts">
    <ul>{accounts.map(({ client, name, signedIn, direct }) => {
      const on = client === active && direct
      const label = name === 'ChatGPT' || accounts.some(other => other.client !== client && other.name === name)
        ? name + ' · ' + client.slice(-6) : name
      const login = () => void run({ kind: 'login', client })
      const [title, act] = signedIn && direct ? [t("切换"), () => void run({ kind: 'select', client })] as const
        : [signedIn ? t("重新授权") : t("登录"), login] as const
      return <li className="cete_account" key={client} role="group" aria-label={label} data-on={on || undefined}>
        <i aria-hidden="true">{[...label][0]?.toUpperCase()}</i>
        <span><strong title={label}>{label}</strong>
          <small>{on ? t("正在使用") : !signedIn ? t("已退出") : direct ? t("已登录") : t("未授权使用方案额度")}</small>
        </span>
        {!on && <button className="cete_btn cete_btn_sm" disabled={!!pending} type="button" onClick={act}>{title}</button>}
        {signedIn && <MenuButton label={t("管理账号")} disabled={!!pending}>{() => <>
          {direct && <MenuItem icon="refresh" onClick={login}>{t("重新授权")}</MenuItem>}
          <MenuItem icon="close" onClick={() => void run({ kind: 'logout', client })}>{t("退出登录")}</MenuItem>
        </>}</MenuButton>}
      </li>
    })}</ul>
    {waiting || <button type="button" className="cete_text_action" disabled={!!pending} onClick={() => void run({ kind: 'login' })}>
      <Icon name="plus" size={14} />{t("添加其他账号")}</button>}
    {problem}
  </div>
}
