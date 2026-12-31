import { isPlan } from '@cete/contracts/plans.ts'
import { Notice } from '../../components/ui/Notice.tsx'
import { useId, useRef, useState } from 'react'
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
  const [reveal, setReveal] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const [untested, setUntested] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const problemId = useId()
  const current = settings?.provider
  const provider = choice ?? (isBuiltInProvider(current) && !isPlan(current) ? current : official)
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
      <select className="cete_input" aria-label={t("Model provider")} value={provider} disabled={busy}
        onChange={event => { setChoice(event.target.value as BuiltInProviderId); reset() }}>
        {(Object.keys(providers) as BuiltInProviderId[]).filter(id => !isPlan(id)).map(id => <option key={id} value={id}>{providerName(id)}</option>)}
      </select>
      <span className="cete_secret_wrap">
        <input ref={input} type={reveal ? 'text' : 'password'} className="cete_input" data-autofocus={autoFocus} autoComplete="off" spellCheck={false}
          aria-label={t("API key")} placeholder={provider === official ? 'sk-…' : t("Paste your API key")}
          aria-invalid={Boolean(problem)} aria-describedby={problem ? problemId : undefined}
          value={key} disabled={busy} onChange={event => { setKey(event.target.value); reset() }} />
        <button type="button" className="cete_icon_btn" aria-label={reveal ? t("Hide key") : t("Show key")}
          onClick={() => setReveal(v => !v)}><Icon name={reveal ? 'eyeOff' : 'eye'} size={15} /></button>
      </span>
      <button className="cete_btn cete_btn_primary" disabled={busy || !settings}>{busy ? t("Testing…") : t("Test and connect")}</button>
    </div>
    {problem && <Notice id={problemId} tone="error"
      actions={untested && <button type="button" className="cete_btn cete_btn_sm" onClick={() => void connect(true)}>{t("Save anyway")}</button>}>{problem}</Notice>}
    <small>{t("The key stays on this computer. Model calls may cost money.")}
      <button type="button" className="cete_text_action" onClick={onMore}>{t("Connect a plan or use your own endpoint")}</button></small>
  </form>
}

/** The first card of an empty conversation until a model works. */
export function ConnectModel(form: Props) {
  return <section className="cete_connect" aria-label={t("Connect a model")}>
    <header>
      <span className="cete_guide_icon"><Icon name="key" size={18} /></span>
      <div><b>{t("Connect a model first")}</b>
        <small>{t("Add your provider's API key so agents can start replying.")}</small></div>
    </header>
    <ConnectForm {...form} />
  </section>
}

/** Shown when a message was sent before any model was connected. */
export function ConnectDialog({ onClose, ...form }: Props & { onClose: () => void }) {
  return <Dialog className="cete_connect_dialog" label={t("Connect a model first")} onClose={onClose}>
    <DialogHead title={t("Connect a model first")} onClose={onClose} />
    <div className="cete_modal_body">
      <p className="cete_hint">{t("Your draft is kept and will be sent once a model is connected.")}</p>
      <ConnectForm {...form} autoFocus />
    </div>
  </Dialog>
}
