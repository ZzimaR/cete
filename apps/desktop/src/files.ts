import { lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { relative, dirname } from 'node:path'
import { randomUUID } from 'node:crypto'
import { redactSecrets } from '../../../src/host/memory/extraction.ts'
import { workspaceScope, type WorkspaceScope } from './workspace.ts'
import { changePreview, headText, partialChange } from './review.ts'
export { checkedPath, guardProfile } from './workspace.ts'
import type { ToolSchema } from './deepseek.ts'

export interface ApprovalInput {
  hostSessionId?: string
  callId?: string
  tool: string
  kind: 'create' | 'edit' | 'roster'
  path?: string
  detail: string
  truncated?: boolean
  canRemember?: boolean
}
export type Approve = (request: ApprovalInput, signal: AbortSignal) => Promise<boolean>
export interface Tool extends ToolSchema {
  execute(args: Record<string, unknown>, context: Execution): Promise<unknown>
  output?: { render(args: Record<string, unknown>, result: unknown): { text?: string }[] }
}
export interface Execution {
  name: string
  callId: string
  arguments: Record<string, unknown>
  signal: AbortSignal
  agent: { id: string }
}

function textFile(path: string): string {
  const stat = lstatSync(path)
  if (!stat.isFile() || stat.size > 1024 * 1024) throw Error('仅支持 1 MB 以内的文本文件。')
  const data = readFileSync(path)
  if (data.includes(0)) throw Error('无法读取二进制文件。')
  return new TextDecoder('utf-8', { fatal: true }).decode(data)
}

function tool(name: string, description: string, keys: string[], execute: Tool['execute']): Tool {
  const properties = Object.fromEntries(keys.map(key => [key, { type: 'string' }]))
  return { name, description, parameters: { type: 'object', properties, required: keys, additionalProperties: false }, execute }
}

export function workspaceTools(cwd: string | WorkspaceScope, approve: Approve, writable: () => boolean, profile?: string): Tool[] {
  const scope = typeof cwd === 'string' ? workspaceScope(cwd, profile) : cwd
  const pathFor = (raw: unknown) => scope.resolveFile(raw).path
  const modify = async (args: Record<string, unknown>, run: Execution) => {
    if (!writable()) throw Error('当前角色仅可读取文件。')
    run.signal.throwIfAborted()
    const { path, root } = scope.resolveFile(args.file_path, true)
    const stat = lstatSync(path, { throwIfNoEntry: false })
    const previous = stat ? textFile(path) : undefined
    let content = args.content
    if (run.name === 'edit') {
      const { old_string: before, new_string: after } = args
      if (typeof before !== 'string' || !before || typeof after !== 'string' || previous?.split(before).length !== 2) {
        throw Error('待替换文本必须在文件中恰好出现一次。')
      }
      content = previous.replace(before, () => after)
    }
    if (typeof content !== 'string' || Buffer.byteLength(content) > 1024 * 1024) throw Error('文件内容无效或过大。')
    if (content === previous) return 'No changes'
    const detail = changePreview(previous ?? '', content, 16_000)
    // A session grant skips the question only. Role, folder and staleness checks below still apply.
    const consent = await approve({
      hostSessionId: run.agent.id, callId: run.callId, tool: run.name, kind: stat ? 'edit' : 'create', path, detail,
      truncated: detail.includes(partialChange), canRemember: true,
    }, run.signal)
    run.signal.throwIfAborted()
    if (!consent) throw Error('用户未批准本次写入。')
    if (!writable()) throw Error('当前角色仅可读取文件。')
    scope.resolveFile(path, true)
    const current = lstatSync(path, { throwIfNoEntry: false })
    if (stat ? current?.ino !== stat.ino || current.dev !== stat.dev || textFile(path) !== previous : current) {
      throw Error('文件已变动，请重新读取。')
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
      return readdirSync(parent, { withFileTypes: true }).filter(d => scope.visibleChild(parent, d.name, d.isSymbolicLink()))
        .slice(0, 300).map(d => d.name + (d.isDirectory() ? '/' : '')).join('\n')
    }),
    tool('read', 'Read a UTF-8 text file in this workspace.', ['file_path'], async args =>
      redactSecrets(textFile(pathFor(args.file_path))).slice(0, 50000)),
    tool('grep', 'Find a literal substring in a text file with line numbers.', ['file_path', 'pattern'], async args =>
      redactSecrets(textFile(pathFor(args.file_path))).split('\n').flatMap((s,i) => s.includes(String(args.pattern))
        ? [String(i + 1) + ': ' + s] : []).slice(0, 100).join('\n').slice(0, 24000)),
    tool('git_diff', 'Review one existing workspace text file against its committed HEAD version. Use a configured repository root. A ⋯⋯⋯ line marks omitted changes.', ['file_path'], async (args, run) => {
      const { path, root } = scope.resolveFile(args.file_path)
      const before = await headText(root, path, run.signal)
      return changePreview(before, textFile(pathFor(path)), 16000)
    }),
    tool('write', 'Create or replace a UTF-8 file. Requires explicit local approval.', ['file_path', 'content'], modify),
    tool('edit', 'Replace exactly one matching string in a UTF-8 file. Requires local approval.',
      ['file_path', 'old_string', 'new_string'], modify),
  ]
}
