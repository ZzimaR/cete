import { useId, useRef, useState } from 'react'
import type { CeteStatusSnapshot } from '../../shared/types.ts'
import type { TestConnectionResult } from '../../shared/desktop.ts'
import { isBuiltInProvider, official, providers, type BuiltInProviderId } from '../../shared/providers.ts'
import { t } from '../i18n.ts'
import { Icon } from '../icons.tsx'
import { keyProblem, providerName, testNote } from '../settings/connection.ts'
import { useDesktopSettings } from '../settings/useDesktopSettings.ts'

interface Props {
  /** The key works, or the user chose to keep it without a successful test. */
  onConnected: () => void
  onMore: () => void
  autoFocus?: boolean
}

/** Provider and key in one step: check the shape, test it, then save it. */
function ConnectForm({ onConnected, onMore, autoFocus }: Props) {
  const { settings, save } = useDesktopSettings()
  const [choice, setChoice] = useState<BuiltInProviderId>()
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const [untested, setUntested] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const problemId = useId()
  const current = settings?.provider
  const provider = choice ?? (isBuiltInProvider(current) ? current : official)
  const reset = () => { setProblem(''); setUntested(false) }
  const fail = (text: string) => {
    setProblem(text)
    input.current?.focus()
  }

  const store = async (apiKey: string, models: string[] = []) => {
    // The key belongs to one provider, so the provider is selected before its key is stored.
    const saved = (provider === current || await save({ provider })) &&
      await save({ apiKey, expectedProvider: provider, ...(models.length ? { models } : {}) })
    if (saved) onConnected()
    else fail(t("未能保存密钥，请重试。"))
  }
  const connect = async (force = false) => {
    const apiKey = key.trim()
    const wrong = apiKey ? keyProblem(provider, apiKey) : t("请先填写 API 密钥。")
    if (wrong || busy || !settings || !window.ceteDesktop) return wrong && fail(wrong)
    setBusy(true)
    reset()
    try {
      if (force) return await store(apiKey)
      const result: TestConnectionResult = await window.ceteDesktop.testConnection({ provider, apiKey }).catch(() => ({ status: 'failed' }))
      if (result.status === 'rejected' || result.status === 'failed') {
        fail(testNote(result))
        setUntested(result.status === 'failed')
      } else await store(apiKey, result.models)
    } finally { setBusy(false) }
  }

  return <form className="cete_connect_form" onSubmit={event => { event.preventDefault(); void connect() }}>
    <div className="cete_connect_fields">
      <select className="cete_input" aria-label={t("模型服务商")} value={provider} disabled={busy}
        onChange={event => { setChoice(event.target.value as BuiltInProviderId); reset() }}>
        {(Object.keys(providers) as BuiltInProviderId[]).map(id => <option key={id} value={id}>{providerName(id)}</option>)}
      </select>
      <input ref={input} type="password" className="cete_input" autoFocus={autoFocus} autoComplete="off" spellCheck={false}
        aria-label={t("API 密钥")} placeholder={provider === official ? 'sk-…' : t("粘贴 API 密钥")}
        aria-invalid={Boolean(problem)} aria-describedby={problem ? problemId : undefined}
        value={key} disabled={busy} onChange={event => { setKey(event.target.value); reset() }} />
      <button className="cete_btn cete_btn_primary" disabled={busy || !settings}>{busy ? t("正在测试…") : t("测试并连接")}</button>
    </div>
    {problem && <div id={problemId} role="alert" className="cete_connect_problem">
      <span>{problem}</span>
      {untested && <button type="button" className="cete_text_action" onClick={() => void connect(true)}>{t("仍然保存")}</button>}
    </div>}
    <small>{t("密钥只保存在这台电脑上，模型调用可能产生费用。")}
      <button type="button" className="cete_text_action" onClick={onMore}>{t("使用自己的接口")}</button></small>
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
  return <div className="cete_backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}
    onKeyDown={event => { if (event.key === 'Escape' && !event.nativeEvent.isComposing) { event.stopPropagation(); onClose() } }}>
    <section className="cete_modal cete_connect_dialog" role="dialog" aria-modal="true" aria-label={t("先连接一个模型")}>
      <div className="cete_modal_head"><strong>{t("先连接一个模型")}</strong>
        <button type="button" className="cete_icon_btn" aria-label={t("关闭")} onClick={onClose}><Icon name="close" /></button></div>
      <div className="cete_modal_body">
        <p className="cete_hint">{t("草稿已保留，连接成功后会自动发送。")}</p>
        <ConnectForm {...form} autoFocus />
      </div>
    </section>
  </div>
}
