import { useState } from 'react'
import { official } from '@cete/contracts/providers.ts'
import type { DeepSeekBalance } from '@cete/contracts/desktop.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { t } from '../../i18n/index.ts'
import { keyPages } from './connection.ts'

/** A subscription links to its own usage page. Only the official DeepSeek API offers a balance. */
export function ProviderUsage({ provider }: { provider: string }) {
  const [result, setResult] = useState<DeepSeekBalance | 'loading'>()
  if (provider === 'chatgpt') return <a className="cete_model_usage" href={keyPages.chatgpt} target="_blank" rel="noreferrer">
    {t("查看方案用量")} <Icon name="external" size={12} />
  </a>
  if (provider !== official) return null
  const load = async () => {
    if (result === 'loading') return
    setResult('loading')
    try { setResult(await window.ceteDesktop.deepSeekBalance()) }
    catch { setResult({ status: 'failed' }) }
  }
  const summary = !result ? t("查询余额") : result === 'loading' ? t("查询中…")
    : result.status === 'ok' ? [!result.available && t("余额不足"), ...result.balances.map(b => b.currency + ' ' + b.total)].filter(Boolean).join(' · ')
    : result.status === 'rejected' ? t("密钥无效") : result.status === 'missing' ? t("未配置凭据") : t("查询失败，重试")
  return <button type="button" className="cete_text_action cete_model_usage" aria-live="polite" title={summary}
    disabled={result === 'loading'} onClick={() => void load()}>
    {summary}{result && result !== 'loading' && <Icon name="refresh" size={12} />}
  </button>
}
