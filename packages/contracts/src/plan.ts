/** A plan and the steps of carrying it out, as a model writes them and the interface shows them. */

/** DSH gives its own tool the same name and arguments, so one reader covers both hosts. */
export const TODO_TOOL = 'todo_write'
export const todoStatuses = ['pending', 'in_progress', 'completed'] as const

export interface TodoItem {
  content: string
  status: typeof todoStatuses[number]
}

const MAX_ITEMS = 50
const MAX_LENGTH = 300

/** The whole list from the arguments of one call, or nothing when it is not a list. */
export function readTodos(args: unknown): TodoItem[] | undefined {
  const rows: unknown = (args as { todos?: unknown } | null | undefined)?.todos
  if (!Array.isArray(rows)) return
  const items: TodoItem[] = []
  for (const row of rows.slice(0, MAX_ITEMS) as ({ content?: unknown; status?: unknown } | null)[]) {
    if (typeof row?.content !== 'string' || !row.content.trim()) return
    if (row.status === 'cancelled') continue
    const status = todoStatuses.find(value => value === row.status)
    if (!status) return
    items.push({ content: row.content.trim().slice(0, MAX_LENGTH), status })
  }
  return items
}

/** A reply in plan mode is a plan once it has a title. Without one it is a question or an answer. */
export function readPlan(text: string): { intro: string; title: string; body: string } | undefined {
  let fence = ''
  let start = 0
  for (const line of text.split('\n')) {
    const mark = /^\s{0,3}(```|~~~)/.exec(line)?.[1]
    if (mark) fence = fence === mark ? '' : fence || mark
    const title = !fence && /^#{1,3}\s+(.+?)\s*#*\s*$/.exec(line)?.[1]?.replace(/[*`]/g, '')
    if (title) return { intro: text.slice(0, start).trim(), title, body: text.slice(start + line.length).trim() }
    start += line.length + 1
  }
}
