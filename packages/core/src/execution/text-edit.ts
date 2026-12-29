import { diffLines } from 'diff'

/** Use the same bounded line comparison for the change journal and desktop approval previews. */
export function compareLines(before: string, after: string) {
  return diffLines(before, after, { maxEditLength: 3000, timeout: 75 })
}

const BOM = '\uFEFF'

/** File text as models see it: no byte order mark and LF line endings. */
export function lineView(source: string) {
  return (source.startsWith(BOM) ? source.slice(1) : source).replaceAll('\r\n', '\n')
}

/** Write LF text with the line ending that most lines of the existing file use. */
function matchNewlines(text: string, source: string) {
  const windows = source.split('\r\n').length - 1
  return windows > source.split('\n').length - 1 - windows ? text.replaceAll('\n', '\r\n') : text
}

/**
 * Find text in the line view and replace it in the source, so the byte order mark and
 * the line endings of every untouched line stay as they are.
 */
export function replaceText(source: string, before: string, after: string, all = false) {
  const view = lineView(source)
  const wanted = lineView(before)
  const matches: number[] = []
  if (wanted) {
    for (let at = view.indexOf(wanted); at !== -1; at = view.indexOf(wanted, at + wanted.length)) matches.push(at)
  }
  if (!matches.length || (matches.length > 1 && !all)) return { count: matches.length }

  const replacement = matchNewlines(lineView(after), source)
  let sourceAt = source.startsWith(BOM) ? 1 : 0
  let viewAt = 0
  // Offsets only move forward. A CRLF counts as one character of the view.
  const advance = (target: number) => {
    for (; viewAt < target; viewAt++) sourceAt += source[sourceAt] === '\r' && source[sourceAt + 1] === '\n' ? 2 : 1
    return sourceAt
  }
  let text = ''
  let copied = 0
  for (const at of matches) {
    text += source.slice(copied, advance(at)) + replacement
    copied = advance(at + wanted.length)
  }
  return { count: matches.length, text: text + source.slice(copied) }
}

/** Replace a whole file but keep its byte order mark and line endings. */
export function overwriteText(source: string, content: string) {
  if (!source.includes('\n')) return source.startsWith(BOM) && !content.startsWith(BOM) ? BOM + content : content
  return (source.startsWith(BOM) ? BOM : '') + matchNewlines(lineView(content), source)
}
