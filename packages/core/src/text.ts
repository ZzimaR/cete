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

/**
 * Truncate Markdown while preserving line breaks, headings, lists and balanced code fences/spans.
 * Avoids collapsing newlines (which turns a heading on line 1 into a heading spanning the entire excerpt).
 */
export function clipMarkdown(text: string, max: number): string {
  const source = String(text ?? '').replace(/\r\n/g, '\n').trim()
  if (source.length <= max) return source
  let cut = source.slice(0, max).replace(/[\uD800-\uDBFF]$/, '')
  // Prefer ending on a clean line break or space so words and links are not split mid-token.
  const lastNewline = cut.lastIndexOf('\n')
  if (lastNewline >= Math.floor(max * 0.6)) {
    cut = cut.slice(0, lastNewline)
  } else {
    const lastSpace = cut.lastIndexOf(' ')
    if (lastSpace >= Math.floor(max * 0.75)) cut = cut.slice(0, lastSpace)
  }
  cut = cut.trimEnd()
  let openFence: string | null = null
  for (const line of cut.split('\n')) {
    const m = /^\s*(```+|~~~+)/.exec(line)
    if (!m) continue
    const marker = m[1]!
    if (!openFence) openFence = marker[0]!.repeat(marker.length)
    else if (marker[0] === openFence[0] && marker.length >= openFence.length) openFence = null
  }
  if (openFence) {
    return `${cut}\n${openFence}\n\n…`
  }
  // Drop an unclosed inline backtick span on the final line so trailing code markup does not bleed.
  const lines = cut.split('\n')
  const tail = lines[lines.length - 1] ?? ''
  const ticks = (tail.match(/`/g) ?? []).length
  if (ticks % 2 === 1) {
    const idx = tail.lastIndexOf('`')
    lines[lines.length - 1] = tail.slice(0, idx).replace(/[,，、:：\s-]+$/, '')
    cut = lines.join('\n').trimEnd()
  }
  return `${cut}…`
}
