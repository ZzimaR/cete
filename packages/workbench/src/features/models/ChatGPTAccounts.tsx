import { useState } from 'react'
import type { ChatGPTAction, ChatGPTFailure, ChatGPTState } from '@cete/contracts/desktop.ts'
import { Notice } from '../../components/ui/Notice.tsx'
import { MenuButton, MenuItem } from '../../components/ui/Menu.tsx'
import { Dialog, DialogHead } from '../../components/ui/Dialog.tsx'
import { Icon } from '../../components/ui/icons.tsx'
import { t } from '../../i18n/index.ts'
import { keyPages } from './connection.ts'
import { newestFirst } from './modelLabels.ts'

const welcomeKey = 'cete.chatgpt.plan.acknowledged'

export function ChatGPTWelcome() {
  const [seen, setSeen] = useState(() => localStorage.getItem(welcomeKey) === '1')
  if (seen) return null
  const close = () => {
    localStorage.setItem(welcomeKey, '1')
    setSeen(true)
  }
  const title = t("已启用 ChatGPT 方案")
  return <Dialog className="cete_provider_dialog cete_account_welcome" label={title} onClose={close}>
    <DialogHead title={title} onClose={close} />
    <div className="cete_modal_body">
      {t("在 Cete 中选择 ChatGPT 模型时，符合条件的请求会使用你的 ChatGPT 方案额度或积分。你可以在 ChatGPT 设置中查看和管理用量。")}
    </div>
    <div className="cete_modal_foot">
      <button type="button" className="cete_btn cete_btn_primary" data-autofocus onClick={close}>{t("知道了")}</button>
    </div>
  </Dialog>
}

export function ChatGPTAccounts({ state, onManage }: { state?: ChatGPTState; onManage?: () => void }) {
  const [pending, setPending] = useState<ChatGPTAction>()
  const [notice, setNotice] = useState<ChatGPTFailure | 'local' | 'disabled' | 'error'>()
  const accounts = state?.accounts ?? []
  const messages = {
    local: t("已在本机退出。远端撤销未确认，可在 ChatGPT 设置中断开连接。"),
    disabled: t("已登录，尚未允许使用 ChatGPT 方案。可重新授权或使用其他服务商。"),
    storage: t("无法读取或保存 ChatGPT 登录信息。请检查系统密钥存储和文件权限。"),
    authorization: t("未收到有效的浏览器授权。请重新登录并在浏览器中完成授权。"),
    exchange: t("无法获取 ChatGPT 访问令牌。请检查网络后重新登录。"),
    identity: t("无法验证 ChatGPT 账号。请检查系统时间，并用同一账号重新登录。"),
    models: t("已登录，但未能加载可用模型。请检查方案权限后重试。"),
    error: t("操作未完成，请重试。"),
  }
  async function run(action: ChatGPTAction) {
    onManage?.()
    setPending(action)
    setNotice(undefined)
    const result = await window.ceteDesktop.chatGPT(action).catch(() => 'error' as const)
    setPending(undefined)
    if (result !== 'ok') setNotice(result)
  }
  return <div className="cete_provider_form cete_accounts">
    {!accounts.length ? <p className="cete_provider_note">{t("在浏览器授权，使用所选账号的 ChatGPT 额度。令牌由系统加密保存。")}</p>
      : <div>{accounts.map(({ client, name, signedIn, direct }) => {
        const active = client === state?.active && direct
        const label = name === 'ChatGPT' || accounts.some(other => other.client !== client && other.name === name)
          ? name + ' · ' + client.slice(-6) : name
        const login = () => void run({ kind: 'login', client })
        return <div className="cete_account" key={client} role="group" aria-label={label}>
          <span><strong title={label}>{label}</strong>
            <small>{active ? t("正在使用") : !signedIn ? t("已退出") : direct ? t("已登录") : t("未授权使用方案额度")}</small>
          </span>
          <div className="cete_account_actions">
            {signedIn && direct ? <button className="cete_btn cete_btn_sm" disabled={!!pending} type="button"
              onClick={() => void run({ kind: 'select', client })}>{active ? t("刷新模型") : t("切换")}</button>
              : <button className="cete_btn cete_btn_sm" disabled={!!pending} type="button"
                onClick={login}>{signedIn ? t("重新授权") : t("登录")}</button>}
            {signedIn && <MenuButton label={t("管理账号")} disabled={!!pending}>{() => <>
              {direct && <MenuItem onClick={login}>{t("重新授权")}</MenuItem>}
              <MenuItem onClick={() => void run({ kind: 'logout', client })}>{t("退出登录")}</MenuItem>
            </>}</MenuButton>}
          </div>
        </div>
      })}</div>}
    {pending && <small role="status">{pending.kind === 'login' ? t("等待浏览器授权…") : t("正在处理…")}</small>}
    {notice && <Notice tone={notice === 'local' || notice === 'disabled' ? 'warning' : 'error'}>{messages[notice]}</Notice>}
    <div className="cete_provider_actions">
      {accounts.length > 0 ? <>
        <button type="button" className="cete_text_action" disabled={!!pending}
          onClick={() => void run({ kind: 'login' })}><Icon name="plus" size={14} />{t("添加其他账号")}</button>
        {state?.active && <a href={keyPages.chatgpt} target="_blank" rel="noreferrer">{t("查看方案用量")} <Icon name="external" size={12} /></a>}
      </> : <button type="button" className="cete_btn cete_btn_primary" data-oai-siwc-button="" disabled={!!pending}
        onClick={() => void run({ kind: 'login' })}>Continue with ChatGPT</button>}
    </div>
    {!!state?.models.length && <div className="cete_provider_list">
      <h4>{t("模型列表")}</h4>
      {newestFirst(state.models, m => m.slug).map(m => <div className="cete_account_model" key={m.slug} title={m.slug}>{m.name}</div>)}
    </div>}
  </div>
}
