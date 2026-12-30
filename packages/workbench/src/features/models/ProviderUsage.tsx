import { useState } from 'react'
import type { DeepSeekBalance as Balance } from '@cete/contracts/desktop.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { t } from '../../i18n/index.ts'
import { keyPages } from './connection.ts'
import { ProviderMark } from './ProviderMark.tsx'

/** Only OpenAI knows what is left of the plan, so this leads to its page. */
export function ManageUsage() {
  return <a className="cete_usage_link" href={keyPages.chatgpt} target="_blank" rel="noreferrer">{t("管理用量")}<Icon name="external" size={12} /></a>
}

/** Say whose allowance a request uses, as the sign-in guidelines ask. https://developers.openai.com/siwc/ui-ux-guidelines */
export function PlanInUse() {
  return <div className="cete_plan_in_use"><ProviderMark id="chatgpt" name="ChatGPT" /><span>{t("正在使用 ChatGPT 方案")}</span><ManageUsage /></div>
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
  const summary = !result ? t("查询余额") : result === 'loading' ? t("查询中…")
    : result.status === 'ok' ? [!result.available && t("余额不足"), ...result.balances.map(b => b.currency + ' ' + b.total)].filter(Boolean).join(' · ')
    : result.status === 'rejected' ? t("密钥无效") : result.status === 'missing' ? t("未配置凭据") : t("查询失败，重试")
  return <button type="button" className="cete_usage_link" data-aside="" aria-live="polite" title={summary}
    disabled={result === 'loading'} onClick={() => void load()}>
    {summary}{result && result !== 'loading' && <Icon name="refresh" size={12} />}
  </button>
}
