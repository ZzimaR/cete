export interface ListEdit {
  text: string
  cursor: number
}

const TASK_RE = /^(\s*)([-*+])\s+\[([ xX])\]\s+(.*)$/
const EMPTY_TASK_RE = /^(\s*)([-*+])\s+\[([ xX])\]\s*$/
const ORDERED_RE = /^(\s*)(\d+)(?:([.)])(\s+)|(、)(\s*))(.*)$/
const EMPTY_ORDERED_RE = /^(\s*)(\d+)([.)、])\s*$/
const BULLET_RE = /^(\s*)([-*+])(\s+)(.*)$/
const EMPTY_BULLET_RE = /^(\s*)([-*+])\s*$/
const QUOTE_RE = /^(\s*)(>\s?)(.+)$/
const EMPTY_QUOTE_RE = /^(\s*)>\s*$/

/** Returns true when `offset` sits inside an unclosed fenced code block. */
function insideFence(text: string, offset: number): boolean {
  let open: string | null = null
  for (const line of text.slice(0, offset).split('\n')) {
    const m = /^\s*(```+|~~~+)/.exec(line)
    if (!m) continue
    const marker = m[1]!
    if (!open) open = marker[0]!.repeat(marker.length)
    else if (marker[0] === open[0] && marker.length >= open.length) open = null
  }
  return open !== null
}

/**
 * Compute Markdown list or blockquote continuation when the user inserts a newline.
 * Returns `null` when normal newline handling should run instead.
 */
export function continueMarkdownList(text: string, selectionStart: number, selectionEnd: number): ListEdit | null {
  if (selectionStart !== selectionEnd) return null
  if (insideFence(text, selectionStart)) return null
  const lineStart = text.lastIndexOf('\n', selectionStart - 1) + 1
  const lineEndIdx = text.indexOf('\n', selectionStart)
  const lineEnd = lineEndIdx === -1 ? text.length : lineEndIdx
  const beforeCursor = text.slice(lineStart, selectionStart)
  const afterCursor = text.slice(selectionStart, lineEnd)

  // Empty marker line: exit the list cleanly instead of inserting another marker.
  if (!afterCursor.trim() && (
    EMPTY_TASK_RE.test(beforeCursor) ||
    EMPTY_ORDERED_RE.test(beforeCursor) ||
    EMPTY_BULLET_RE.test(beforeCursor) ||
    EMPTY_QUOTE_RE.test(beforeCursor)
  )) {
    const next = text.slice(0, lineStart) + text.slice(lineEnd)
    return { text: next, cursor: lineStart }
  }

  let prefix: string | null = null
  const task = TASK_RE.exec(beforeCursor)
  if (task) {
    prefix = `${task[1]}${task[2]} [ ] `
  } else {
    const ordered = ORDERED_RE.exec(beforeCursor)
    if (ordered) {
      const nextNum = Number(ordered[2]) + 1
      const sep = ordered[3] ?? ordered[5]!
      const space = ordered[4] ?? ordered[6] ?? ''
      prefix = `${ordered[1]}${nextNum}${sep}${space}`
    } else {
      const bullet = BULLET_RE.exec(beforeCursor)
      if (bullet) {
        prefix = `${bullet[1]}${bullet[2]}${bullet[3]}`
      } else {
        const quote = QUOTE_RE.exec(beforeCursor)
        if (quote) prefix = `${quote[1]}${quote[2]}`
      }
    }
  }
  if (!prefix) return null
  const insertion = '\n' + prefix
  return {
    text: text.slice(0, selectionStart) + insertion + text.slice(selectionEnd),
    cursor: selectionStart + insertion.length,
  }
}
