import { ApiError } from '../../api/http.ts'
import { displayError, t } from '../../i18n/index.ts'

export type FailureCause = 'key' | 'balance' | 'limit' | 'connection' | 'service' | 'empty' | 'timeout' | 'other'

/** Hosts and providers report failures in their own words. Reduce them to what the user can do. */
export function failureCause(error = ''): FailureCause {
  if (/超时|timed? ?out|stalled without progress/i.test(error)) return 'timeout'
  if (/余额|insufficient (?:balance|quota|funds)|\b402\b|payment required/i.test(error)) return 'balance'
  if (/速率限制|rate.?limit|too many requests|\b429\b/i.test(error)) return 'limit'
  if (/authenticat|API Key|密钥|unauthori[sz]ed|forbidden|invalid.{0,12}key|\b40[13]\b/i.test(error)) return 'key'
  if (/^terminated$|回复中断|fetch failed|socket hang up|ECONN|ENOTFOUND|EAI_AGAIN|network|other side closed|premature close/i.test(error)) return 'connection'
  if (error === 'The model returned no text.' || /没有返回文本|empty (?:response|reply)/i.test(error)) return 'empty'
  if (/HTTP 5\d\d|\b50[0234]\b|overloaded|service unavailable|bad gateway/i.test(error)) return 'service'
  return 'other'
}

export function failureText(details?: unknown): string {
  if (details instanceof ApiError && details.notice) return displayError(details)
  const error = details instanceof Error ? details.message : typeof details === 'string' ? details : ''
  if (error === 'ChatGPT 请求未完成，请检查模型和方案权限。' || error === 'ChatGPT request failed. Check model and plan access.') {
    return t("ChatGPT could not finish this request. Retry first. If it keeps failing, check model and plan access.")
  }
  switch (failureCause(error)) {
    case 'key': return t("The model key is missing or not valid. Check the model settings.")
    case 'balance': return t("The provider account is out of credit. Top it up, then retry.")
    case 'limit': return t("Too many requests. Wait a moment, then retry.")
    case 'connection': return t("The connection to the model dropped. This reply is incomplete.")
    case 'service': return t("The model provider is unavailable. Retry in a while.")
    case 'empty': return t("The model returned nothing. Retry or switch models.")
    case 'timeout': return t("Stopped after too long without progress.")
    default: return error ? t(error) : t("Run failed")
  }
}
