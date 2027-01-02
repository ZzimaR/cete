import { lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { relative, dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { containsSecretPattern, redactSecrets } from '@cete/contracts/secret-patterns.ts'
import { lineView, overwriteText, replaceText } from '@cete/core/execution/text-edit.ts'
import { workspaceScope, type WorkspaceScope } from './workspace.ts'
import { changePreview, headText, partialChange } from './review.ts'
export { checkedPath, guardProfile } from './workspace.ts'
import type { LocalTool as Tool, LocalToolExecution as Execution } from '@cete/core/tools/registry.ts'
export type { Tool, Execution }

export interface ApprovalInput {
  hostSessionId?: string
  callId?: string
  tool: string
  kind: 'create' | 'edit' | 'roster' | 'web' | 'tool'
  path?: string
  detail: string
  truncated?: boolean
  canRemember?: boolean
  /** What a remembered answer covers when it is a command. */
  rememberFor?: string
}
export type Approve = (request: ApprovalInput, signal: AbortSignal) => Promise<boolean>

const MB = 1024 * 1024
/** Reading is paged, so it accepts larger files than a change, which is reviewed as a whole. */
export const READ_LIMIT = 10 * MB
const WRITE_LIMIT = MB
const PAGE_LINES = 2000
const PAGE_LENGTH = 50_000
const LINE_LENGTH = 2000
const LIST_ENTRIES = 300

/** The exact text of a file, including its byte order mark. */
export function textFile(path: string, limit: number): string {
  const stat = lstatSync(path)
  if (!stat.isFile()) throw Error('This is not a file. Use list for folders.')
  if (stat.size > limit) throw Error(`Only text files up to ${limit / MB} MB are supported.`)
  const data = readFileSync(path)
  if (data.includes(0)) throw Error('Binary files cannot be read.')
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data)
  } catch {
    throw Error('The file is not UTF-8 text and cannot be read.')
  }
}

type Properties = Record<string, { type: 'string' | 'integer' | 'boolean'; minimum?: number; description?: string }>
export function tool(name: string, description: string, required: string[], execute: Tool['execute'], optional: Properties = {}): Tool {
  const properties: Properties = { ...Object.fromEntries(required.map(key => [key, { type: 'string' }])), ...optional }
  return { name, description, parameters: { type: 'object', properties, required, additionalProperties: false }, execute }
}

/** Numbered lines from `offset`, with a closing note whenever something was left out. */
function readPage(source: string, offset = 1, limit = PAGE_LINES) {
  const lines = redactSecrets(lineView(source)).split('\n')
  if (lines.length > 1 && !lines.at(-1)) lines.pop()
  if (offset > lines.length) throw Error(`The file has only ${lines.length} lines.`)
  const wanted = lines.slice(offset - 1, offset - 1 + Math.min(limit, PAGE_LINES))
  // A long line read on its own gets the whole page.
  const width = wanted.length === 1 ? PAGE_LENGTH : LINE_LENGTH
  const page: string[] = []
  let length = 0
  for (const line of wanted) {
    const shown = line.length > width
      ? `${line.slice(0, width)} [cut, ${line.length} characters${width === LINE_LENGTH ? '. Read this line alone with limit=1' : ''}]` : line
    const numbered = `${offset + page.length}\t${shown}`
    if (page.length && length + numbered.length > PAGE_LENGTH) break
    page.push(numbered)
    length += numbered.length + 1
  }
  const end = offset - 1 + page.length
  if (end < lines.length) page.push(`[Lines ${offset}-${end} of ${lines.length}. Continue with offset=${end + 1}.]`)
  return page.join('\n')
}

const placeholders = (text: string) => text.match(/\[REDACTED(?:_[A-Z_]+)?\]/g)?.length ?? 0

function editedText(source: string, args: Record<string, unknown>) {
  const { old_string: before, new_string: after, replace_all: all } = args
  if (typeof before !== 'string' || !before || typeof after !== 'string') throw Error('Provide the original text and the new text.')
  const { count, text } = replaceText(source, before, after, all === true)
  if (text !== undefined) return text
  if (count) throw Error(`The original text appears ${count} times. Include more surrounding lines or set replace_all.`)
  if (placeholders(before)) throw Error('The original text contains a redacted secret, which is not in the file. Replace only the parts around it.')
  throw Error('The original text was not found. Read the file again and leave out line numbers.')
}

export function listFolder(scope: WorkspaceScope, parent: string, details = false) {
  const names = readdirSync(parent, { withFileTypes: true })
    .filter(d => scope.visibleChild(parent, d.name, d.isSymbolicLink())).map(d => d.name + (d.isDirectory() ? '/' : ''))
  const hidden = names.length - LIST_ENTRIES
  const line = (name: string) => {
    const stat = details ? lstatSync(join(parent, name), { throwIfNoEntry: false }) : undefined
    return stat ? `${stat.mtime.toISOString().slice(0, 16)}\t${stat.isFile() ? stat.size : '-'}\t${name}` : name
  }
  return names.slice(0, LIST_ENTRIES).map(line).join('\n') + (hidden > 0 ? `\n[${hidden} more entries. Use glob to narrow them down.]` : '')
}

export function workspaceTools(cwd: string | WorkspaceScope, approve: Approve, writable: () => boolean, profile?: string): Tool[] {
  const scope = typeof cwd === 'string' ? workspaceScope(cwd, profile) : cwd
  const pathFor = (raw: unknown) => scope.resolveFile(raw).path
  const modify = async (args: Record<string, unknown>, run: Execution) => {
    if (!writable()) throw Error('This agent can only read files.')
    run.signal.throwIfAborted()
    const { path, root } = scope.resolveFile(args.file_path, true)
    const stat = lstatSync(path, { throwIfNoEntry: false })
    const previous = stat ? textFile(path, WRITE_LIMIT) : undefined
    let content = args.content
    if (run.name === 'edit') {
      if (previous === undefined) throw Error('The file does not exist. Use write to create it.')
      content = editedText(previous, args)
    } else if (typeof content === 'string' && previous !== undefined) content = overwriteText(previous, content)
    if (typeof content !== 'string' || Buffer.byteLength(content) > WRITE_LIMIT) throw Error('The file is invalid or too large.')
    // Models read secrets as placeholders. Saving one back would destroy the real value.
    if (previous !== undefined && placeholders(content) > placeholders(previous) && containsSecretPattern(previous)) {
      throw Error('The new text contains a redacted secret and would overwrite the real one in the file. Use edit on the parts around it.')
    }
    if (content === previous) return 'No changes'
    const detail = changePreview(previous ?? '', content, 16_000)
    // A session grant skips the question only. Role, folder and staleness checks below still apply.
    const consent = await approve({
      hostSessionId: run.agent.id, callId: run.callId, tool: run.name, kind: stat ? 'edit' : 'create', path, detail,
      truncated: detail.includes(partialChange), canRemember: true,
    }, run.signal)
    run.signal.throwIfAborted()
    if (!consent) throw Error('The user did not approve this change.')
    run.assertAuthorized?.()
    if (!writable()) throw Error('This agent can only read files.')
    scope.resolveFile(path, true)
    const current = lstatSync(path, { throwIfNoEntry: false })
    if (stat ? current?.ino !== stat.ino || current.dev !== stat.dev || textFile(path, WRITE_LIMIT) !== previous : current) {
      throw Error('The file changed. Read it again.')
    }
    mkdirSync(dirname(path), { recursive: true })
    const temp = path + '.' + randomUUID() + '.tmp'
    try {
      writeFileSync(temp, content, { flag: 'wx', mode: stat?.mode ?? 0o600 })
      renameSync(temp, path)
    } finally {
      rmSync(temp, { force: true })
    }
    return 'Saved ' + relative(root, path)
  }
  return [
    tool('list', 'List workspace files. Use . for the primary or an absolute path for other folders.', ['path'], async args => {
      const parent = pathFor(args.path)
      return listFolder(scope, parent)
    }),
    tool('read', 'Read a UTF-8 text file. Each line starts with its number and a tab, which are not part of the file. ' +
      `Returns up to ${PAGE_LINES} lines. Use offset and limit for the rest of a long file. Secrets appear as [REDACTED…].`,
    ['file_path'], async args => readPage(textFile(pathFor(args.file_path), READ_LIMIT),
      args.offset as number | undefined, args.limit as number | undefined), {
      offset: { type: 'integer', minimum: 1, description: 'First line to read, starting at 1.' },
      limit: { type: 'integer', minimum: 1, description: 'Number of lines to read.' },
    }),
    tool('git_diff', 'Review one existing workspace text file against its committed HEAD version. Use a configured repository root. A ⋯⋯⋯ line marks omitted changes.', ['file_path'], async (args, run) => {
      const { path, root } = scope.resolveFile(args.file_path)
      const before = await headText(root, path, run.signal)
      run.signal.throwIfAborted()
      run.assertAuthorized?.()
      return changePreview(before, textFile(pathFor(path), WRITE_LIMIT), 16000)
    }),
    tool('write', 'Create or replace a UTF-8 file. Prefer edit for existing files. Line endings are kept.',
      ['file_path', 'content'], modify),
    tool('edit', 'Replace text in a UTF-8 file. old_string must match the file exactly, without line numbers, and occur once ' +
      'unless replace_all is set. Line endings are kept.',
    ['file_path', 'old_string', 'new_string'], modify, {
      replace_all: { type: 'boolean', description: 'Replace every occurrence.' },
    }),
  ]
}
