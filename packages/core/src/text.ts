/** Keep both the original instruction and final qualifications when space is limited. */
export function excerpt(text: string, limit: number): string {
  if (text.length <= limit) return text
  const marker = '\n[…middle omitted…]\n'
  const edge = Math.floor((limit - marker.length) / 2)
  if (edge < 1) return '…'
  return text.slice(0, edge).replace(/[\uD800-\uDBFF]$/, '') + marker
    + text.slice(-edge).replace(/^[\uDC00-\uDFFF]/, '')
}

export function clip(text: string, max: number): string {
  const flat = String(text ?? '').replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max)}…` : flat
}
