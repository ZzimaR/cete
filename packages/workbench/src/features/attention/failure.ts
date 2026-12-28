import { t } from '../../i18n/index.ts'

export type FailureCause = 'key' | 'balance' | 'limit' | 'connection' | 'service' | 'empty' | 'timeout' | 'other'

/** Hosts and providers report failures in their own words. Reduce them to what the user can do. */
export function failureCause(error = ''): FailureCause {
  if (/超时|timed? ?out|stalled without progress/i.test(error)) return 'timeout'
  if (/余额|insufficient (?:balance|quota|funds)|\b402\b|payment required/i.test(error)) return 'balance'
  if (/速率限制|rate.?limit|too many requests|\b429\b/i.test(error)) return 'limit'
  if (/authenticat|API Key|密钥|unauthori[sz]ed|forbidden|invalid.{0,12}key|\b40[13]\b/i.test(error)) return 'key'
  if (/^terminated$|回复中断|fetch failed|socket hang up|ECONN|ENOTFOUND|EAI_AGAIN|network|other side closed|premature close/i.test(error)) return 'connection'
  if (/没有返回文本|empty (?:response|reply)/i.test(error)) return 'empty'
  if (/HTTP 5\d\d|\b50[0234]\b|overloaded|service unavailable|bad gateway/i.test(error)) return 'service'
  return 'other'
}

export function failureText(error = ''): string {
  switch (failureCause(error)) {
    case 'key': return t("模型服务的密钥缺失或无效，请检查模型设置。")
    case 'balance': return t("模型服务余额不足。充值后可重试。")
    case 'limit': return t("请求太频繁，模型服务暂时限流。稍等片刻再重试。")
    case 'connection': return t("与模型服务的连接中断，回复不完整。")
    case 'service': return t("模型服务暂时不可用。稍后可重试。")
    case 'empty': return t("模型没有返回内容。可重试或换一个模型。")
    case 'timeout': return t("太久没有进展，已自动停止。")
    default: return error ? t(error) : t("执行失败")
  }
}
