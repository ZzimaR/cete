import { getLocale, t } from './index.ts'

export function formatNumber(value: number, options?: Intl.NumberFormatOptions): string {
  return value.toLocaleString(getLocale(), options)
}

export function compactNumber(value: number): string {
  return formatNumber(value, { notation: 'compact', maximumFractionDigits: 1 })
}

export function formatTokenCount(count: number, compact = false): string {
  const params = { count: compact ? compactNumber(count) : formatNumber(count) }
  return count === 1 ? t("{count} token", params) : t("{count} tokens", params)
}
