/**
 * Today's date on this computer. A model has no clock of its own.
 * Day precision keeps the prompt prefix cacheable until midnight.
 */
export function currentDateHint(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  const weekday = now.toLocaleDateString('en-US', { weekday: 'long' })
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  return `\nCurrent local date: ${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} (${weekday}${zone ? ', ' + zone : ''}). ` +
    'Earlier messages may have been written on another day.'
}
