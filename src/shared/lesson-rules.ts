// One readable version lets approval, history, search and expiry operate on
// the entire rule. No second copy of the default can drift out of sync.
export interface LessonException {
  when: string
  action: string
}

export interface LessonRule {
  base: string
  exceptions: LessonException[]
}

export const MAX_EXCEPTIONS = 6

export function formatRule(rule: LessonRule) {
  return [rule.base.trim(), ...rule.exceptions.map(e => '例外「' + e.when.trim() + '」：' + e.action.trim())].join('\n')
}

export function readRule(content: string): LessonRule {
  const lines = content.split('\n')
  const exceptions: LessonException[] = []
  while (lines.length > 1) {
    const match = /^例外「([^「」\r\n]+)」：(.+)$/.exec(lines.at(-1)!)
    if (!match) break
    exceptions.unshift({ when: match[1]!, action: match[2]! })
    lines.pop()
  }
  return { base: lines.join('\n'), exceptions }
}

// Only accept exact quotations. Neither a related topic nor retrieval rank
// establishes that the current feedback justifies a new exception.
export function extendRule(previous: string, candidate: unknown, source: string): string | undefined {
  if (!candidate || typeof candidate !== 'object') return
  const { when, action } = candidate as Partial<LessonException>
  if (typeof when !== 'string' || typeof action !== 'string' || !when.trim() || !action.trim() ||
      when.length > 80 || action.length > 220 || /[「」\r\n]/.test(when) || /[\r\n]/.test(action) ||
      !source.includes(when) || !source.includes(action) || when.trim() === action.trim()) return
  const rule = readRule(previous)
  const index = rule.exceptions.findIndex(e => e.when === when.trim())
  if (index < 0 && rule.exceptions.length >= MAX_EXCEPTIONS) return
  rule.exceptions[index < 0 ? rule.exceptions.length : index] = { when, action }
  const content = formatRule(rule)
  return content !== previous && content.length <= 4000 ? content : undefined
}
