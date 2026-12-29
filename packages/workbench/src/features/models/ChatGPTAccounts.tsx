import { useState } from 'react'
import type { ChatGPTAction, ChatGPTState } from '@cete/contracts/desktop.ts'
import { Notice } from '../../components/ui/Notice.tsx'
import { Icon } from '../../components/ui/icons.tsx'
import { t } from '../../i18n/index.ts'
import { keyPages } from './connection.ts'

export function ChatGPTAccounts({ state }: { state?: ChatGPTState }) {
  const [pending, setPending] = useState<ChatGPTAction>()
  const [notice, setNotice] = useState('')
  async function run(action: ChatGPTAction) {
    setPending(action)
    setNotice('')
    const result = await window.ceteDesktop!.chatGPT(action).catch(() => 'error')
    setPending(undefined)
    if (result === 'local') setNotice(t("已在本机退出。远端撤销未确认，可在 ChatGPT 设置中断开连接。"))
    if (result === 'disabled') setNotice(t("已登录，尚未允许使用 ChatGPT 方案。可重新授权或使用其他服务商。"))
    if (result === 'error') setNotice(t("操作未完成，请检查系统密钥存储、网络和账号授权。"))
  }
  return <div className="cete_provider_form">
    <p className="cete_provider_note">{t("在浏览器授权，使用所选账号的 ChatGPT 额度。令牌由系统加密保存。")}</p>
    {state?.accounts.map(a => <div className="cete_account" key={a.client}>
      <span><strong>{a.name}</strong>
        <small>{a.client.slice(-6)} · {a.client === state.active && a.direct ? t("正在使用") : a.signedIn ? t("已登录") : t("已退出")}</small>
      </span>
      {a.signedIn && a.direct && <button className="cete_btn" disabled={!!pending} type="button"
        onClick={() => void run({ kind: 'select', client: a.client })}>{a.client === state.active ? t("刷新模型") : t("切换")}</button>}
      <button className="cete_btn" disabled={!!pending} type="button"
        onClick={() => void run({ kind: 'login', client: a.client })}>{a.signedIn ? t("重新授权") : t("登录")}</button>
      {a.signedIn && <button className="cete_btn" disabled={!!pending} type="button"
        onClick={() => void run({ kind: 'logout', client: a.client })}>{t("退出登录")}</button>}
    </div>)}
    {pending && <small role="status">{pending.kind === 'login' ? t("等待浏览器授权…") : t("正在处理…")}</small>}
    {notice && <Notice>{notice}</Notice>}
    <div className="cete_provider_actions">
      <a href={keyPages.chatgpt} target="_blank" rel="noreferrer">{t("查看方案用量")} <Icon name="external" size={12} /></a>
      <button type="button" className="cete_btn cete_btn_primary" disabled={!!pending}
        onClick={() => void run({ kind: 'login' })}>Continue with ChatGPT</button>
    </div>
    {!!state?.models.length && <div className="cete_provider_list">
      {state.models.map(m => <div className="cete_account" key={m.slug}><span>{m.name}<small>{m.slug}</small></span></div>)}
    </div>}
  </div>
}
