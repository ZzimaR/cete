import { useState } from 'react'
import type { DeepSeekBalance as Balance } from '@cete/contracts/desktop.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { t } from '../../i18n/index.ts'
import type { PlanManifest } from '@cete/contracts/plans.ts'

export function ManageUsage({ plan }: { plan?: PlanManifest }) {
  if (!plan || plan.mode !== 'account') return null
  return <a className="cete_usage_link" href={plan.link} target="_blank" rel="noreferrer">{t("Manage usage")}<Icon name="external" size={12} /></a>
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
