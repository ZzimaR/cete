import { formatNumber } from '../../i18n/format.ts'

export function fileSize(bytes?: number): string {
  if (bytes === undefined) return ''
  if (bytes < 1024) return `${formatNumber(bytes)} B`
  const decimals = { minimumFractionDigits: 1, maximumFractionDigits: 1 }
  if (bytes < 1024 * 1024) return `${formatNumber(bytes / 1024, decimals)} KB`
  if (bytes < 1024 ** 3) return `${formatNumber(bytes / (1024 * 1024), decimals)} MB`
  return `${formatNumber(bytes / 1024 ** 3, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} GB`
}
