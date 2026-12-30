import { useState } from 'react'
import type { DeepSeekBalance as Balance } from '@cete/contracts/desktop.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { t } from '../../i18n/index.ts'
import { keyPages } from './connection.ts'
import { ProviderMark } from './ProviderMark.tsx'

/** Only OpenAI knows what is left of the plan, so this leads to its page. */
export function ManageUsage() {
  return <a className="cete_usage_link" href={keyPages.chatgpt} target="_blank" rel="noreferrer">{t("Manage usage")}<Icon name="external" size={12} /></a>
}

/** Say whose allowance a request uses, as the sign-in guidelines ask. https://developers.openai.com/siwc/ui-ux-guidelines */
export function PlanInUse() {
  return <div className="cete_plan_in_use"><ProviderMark id="chatgpt" name="ChatGPT" /><span>{t("Using ChatGPT plan")}</span><ManageUsage /></div>
}

/** The official DeepSeek API reports a balance. It is read only when asked for. */
export function DeepSeekBalance() {
  const [result, setResult] = useState<Balance | 'loading'>()
  const load = async () => {
    if (result === 'loading') return
    setResult('loading')
    try { setResult(await window.ceteDesktop.deepSeekBalance()) }
    catch { setResult({ status: 'failed' }) }
  }
  const summary = !result ? t("Check balance") : result === 'loading' ? t("quota::Checking…")
    : result.status === 'ok' ? [!result.available && t("Insufficient balance"), ...result.balances.map(b => b.currency + ' ' + b.total)].filter(Boolean).join(' · ')
    : result.status === 'rejected' ? t("Invalid key") : result.status === 'missing' ? t("No credentials") : t("Failed. Try again")
  return <button type="button" className="cete_usage_link" data-aside="" aria-live="polite" title={summary}
    disabled={result === 'loading'} onClick={() => void load()}>
    {summary}{result && result !== 'loading' && <Icon name="refresh" size={12} />}
  </button>
}
