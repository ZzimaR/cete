import { getLocale, t } from '../../i18n/index.ts'

export function formatTime(ts: number): string {
  if (!ts) return ''
  try {
    const d = new Date(ts)
    const english = getLocale() === 'en'
    const hm = d.toLocaleTimeString(english ? 'en-GB' : 'zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
    if (d.toDateString() === new Date().toDateString()) return hm
    return english ? `${d.getMonth() + 1}/${d.getDate()} ${hm}` : `${d.getMonth() + 1}月${d.getDate()}日 ${hm}`
  } catch {
    return ''
  }
}

/** "2 h 14 min", the time left until a moment. */
export function timeLeft(ts: number): string {
  const minutes = Math.max(1, Math.ceil((ts - Date.now()) / 60_000))
  const [days, hours] = [Math.floor(minutes / 1440), Math.floor(minutes / 60) % 24]
  const parts = days ? [t("{count} 天", { count: days }), hours && t("{count} 小时", { count: hours })]
    : [hours && t("{count} 小时", { count: hours }), minutes % 60 && t("{count} 分钟", { count: minutes % 60 })]
  return parts.filter(Boolean).join(' ')
}

/** "5 minutes ago". The narrow sidebar leaves out "ago". */
export function relativeTime(ts?: number, short = false): string {
  if (!ts) return ''
  const minutes = Math.floor((Date.now() - ts) / 60_000)
  if (minutes < 1) return t("刚刚")
  if (minutes < 60) return short ? t("{count} 分钟", { count: minutes }) : t("{count} 分钟前", { count: minutes })
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return short ? t("{count} 小时", { count: hours }) : t("{count} 小时前", { count: hours })
  const days = Math.floor(hours / 24)
  if (days < 7) return short ? t("{count} 天", { count: days }) : t("{count} 天前", { count: days })
  const date = new Date(ts)
  return getLocale() === 'en' ? `${date.getMonth() + 1}/${date.getDate()}` : `${date.getMonth() + 1}月${date.getDate()}日`
}
