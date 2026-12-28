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
