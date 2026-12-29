import { Notice } from '../../components/ui/Notice.tsx'
import { useId, useRef, useState } from 'react'
import type { CeteStatusSnapshot } from '@cete/contracts/types.ts'
import { isBuiltInProvider, official, providers, type BuiltInProviderId } from '@cete/contracts/providers.ts'
import { t } from '../../i18n/index.ts'
import { Dialog, DialogHead } from '../../components/ui/Dialog.tsx'
import { Icon } from '../../components/ui/icons.tsx'
import { connectProvider, providerName } from './connection.ts'
import { useDesktopSettings } from '../settings/useDesktopSettings.ts'

interface Props {
  /** The key works, or the user chose to keep it without a successful test. */
  onConnected: () => void
  onMore: () => void
  autoFocus?: boolean
}

/** Provider and key in one step: check the shape, test it, then save it. */
function ConnectForm({ onConnected, onMore, autoFocus }: Props) {
  const { settings } = useDesktopSettings()
  const [choice, setChoice] = useState<BuiltInProviderId>()
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const [untested, setUntested] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const problemId = useId()
  const current = settings?.provider
  const provider = choice ?? (isBuiltInProvider(current) && current !== 'chatgpt' ? current : official)
  const reset = () => { setProblem(''); setUntested(false) }
  const fail = (text: string) => {
    setProblem(text)
    input.current?.focus()
  }

  const connect = async (force = false) => {
    if (busy || !settings) return
    setBusy(true)
    reset()
    const result = await connectProvider(provider, key, force, true)
    setBusy(false)
    if (!result.problem) return onConnected()
    fail(result.problem)
    setUntested(Boolean(result.untested))
  }

  return <form className="cete_connect_form" onSubmit={event => { event.preventDefault(); void connect() }}>
    <div className="cete_connect_fields">
      <select className="cete_input" aria-label={t("模型服务商")} value={provider} disabled={busy}
        onChange={event => { setChoice(event.target.value as BuiltInProviderId); reset() }}>
        {(Object.keys(providers) as BuiltInProviderId[]).filter(id => id !== 'chatgpt').map(id => <option key={id} value={id}>{providerName(id)}</option>)}
      </select>
      <input ref={input} type="password" className="cete_input" data-autofocus={autoFocus} autoComplete="off" spellCheck={false}
        aria-label={t("API 密钥")} placeholder={provider === official ? 'sk-…' : t("粘贴 API 密钥")}
        aria-invalid={Boolean(problem)} aria-describedby={problem ? problemId : undefined}
        value={key} disabled={busy} onChange={event => { setKey(event.target.value); reset() }} />
      <button className="cete_btn cete_btn_primary" disabled={busy || !settings}>{busy ? t("正在测试…") : t("测试并连接")}</button>
    </div>
    {problem && <Notice id={problemId} tone="error"
      actions={untested && <button type="button" className="cete_btn cete_btn_sm" onClick={() => void connect(true)}>{t("仍然保存")}</button>}>{problem}</Notice>}
    <small>{t("密钥只保存在这台电脑上，模型调用可能产生费用。")}
      <button type="button" className="cete_text_action" onClick={onMore}>{t("登录 ChatGPT 或使用自己的接口")}</button></small>
  </form>
}

/** The first card of an empty conversation until a model works. */
export function ConnectModel({ status, onCheck, ...form }: Props & { status?: CeteStatusSnapshot | null; onCheck: () => void }) {
  const reason = status?.models.find(model => model.unavailableReason)?.unavailableReason
  return <section className="cete_connect" aria-label={t("连接一个模型")}>
    <header>
      <span className="cete_guide_icon"><Icon name="key" size={18} /></span>
      <div><b>{t("先连接一个模型")}</b>
        <small>{window.ceteDesktop ? t("填入服务商的 API 密钥，智能体就能开始回复。") : t("模型和密钥由 DSH 管理。请在 DSH 的「设置 → 模型」中填写密钥或登录账号。")}</small></div>
      {!window.ceteDesktop && <button type="button" className="cete_btn" onClick={onCheck}><Icon name="refresh" size={14} />{t("重新检查")}</button>}
    </header>
    {window.ceteDesktop ? <ConnectForm {...form} /> : reason && <small className="cete_connect_reason">{t(reason)}</small>}
  </section>
}

/** Shown when a message was sent before any model was connected. */
export function ConnectDialog({ onClose, ...form }: Props & { onClose: () => void }) {
  return <Dialog className="cete_connect_dialog" label={t("先连接一个模型")} onClose={onClose}>
    <DialogHead title={t("先连接一个模型")} onClose={onClose} />
    <div className="cete_modal_body">
      <p className="cete_hint">{t("草稿已保留，连接成功后会自动发送。")}</p>
      <ConnectForm {...form} autoFocus />
    </div>
  </Dialog>
}
