import { getLocale, t } from '../../i18n/index.ts'

export function formatTime(ts: number): string {
  if (!ts || !Number.isFinite(ts)) return ''
  const date = new Date(ts)
  const time: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }
  if (date.toDateString() === new Date().toDateString()) return date.toLocaleTimeString(getLocale(), time)
  return date.toLocaleString(getLocale(), { month: 'short', day: 'numeric', ...time })
}

/** "2 h 14 min", the time left until a moment. */
export function timeLeft(ts: number): string {
  const minutes = Math.max(1, Math.ceil((ts - Date.now()) / 60_000))
  const [days, hours] = [Math.floor(minutes / 1440), Math.floor(minutes / 60) % 24]
  const parts = days ? [t("{count}d", { count: days }), hours && t("{count}h", { count: hours })]
    : [hours && t("{count}h", { count: hours }), minutes % 60 && t("{count}m", { count: minutes % 60 })]
  return parts.filter(Boolean).join(' ')
}

/** "5 minutes ago". The narrow sidebar leaves out "ago". */
export function relativeTime(ts?: number, short = false): string {
  if (!ts || !Number.isFinite(ts)) return ''
  const minutes = Math.floor((Date.now() - ts) / 60_000)
  if (minutes < 1) return t("Just now")
  const relative = new Intl.RelativeTimeFormat(getLocale(), { style: 'short' })
  if (minutes < 60) return short ? t("{count}m", { count: minutes }) : relative.format(-minutes, 'minute')
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return short ? t("{count}h", { count: hours }) : relative.format(-hours, 'hour')
  const days = Math.floor(hours / 24)
  if (days < 7) return short ? t("{count}d", { count: days }) : relative.format(-days, 'day')
  return new Date(ts).toLocaleDateString(getLocale(), { month: 'short', day: 'numeric' })
}
