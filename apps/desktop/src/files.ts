import { lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { relative, resolve, dirname, isAbsolute, sep } from 'node:path'
import { randomUUID } from 'node:crypto'
import { redactSecrets } from '../../../src/host/memory/extraction.ts'
import type { ToolSchema } from './deepseek.ts'

export type Approve = (summary: string, detail: string, signal: AbortSignal) => Promise<boolean>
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

function denied(name: string) {
  return /^(?:\.git|\.ssh|\.aws|\.gnupg|\.env(?:\..*)?|\.npmrc|credentials(?:\..*)?|id_(?:rsa|ed25519)|.*\.(?:pfx|pem|key))$/i.test(name)
}

export function checkedPath(root: string, raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim() || raw.includes('\0')) throw Error('请提供工作区内的路径。')
  const path = resolve(root, raw)
  const rel = relative(root, path)
  if (rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)) throw Error('路径不在工作区内。')
  if (realpathSync.native(root) !== root) throw Error('工作区已变动，请重新选择目录。')
  let current = root
  for (const name of rel.split(sep)) {
    if (denied(name) || name.includes(':') || /[. ]$/.test(name)) throw Error('不能访问受保护的路径。')
    current = resolve(current, name)
    const stat = lstatSync(current, { throwIfNoEntry: false })
    if (stat?.isSymbolicLink() || (stat?.isFile() && stat.nlink > 1)) throw Error('不允许访问链接。')
  }
  return path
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

export function guardProfile(path: string, root: string, profile?: string) {
  if (!profile) return path
  const inside = relative(profile, path)
  if (inside === '..' || inside.startsWith('..' + sep) || isAbsolute(inside)) return path
  // A managed workspace is a leaf directory, never the whole profile, data or workspace tree.
  const parts = relative(profile, root).split(sep)
  if (parts[0] === 'data' && parts[1] === 'workspaces' && ['rooms', 'bots'].includes(parts[2]!) && parts.length >= 4) return path
  throw Error('禁止访问 Cete 个人数据目录。')
}

export function workspaceTools(cwd: string, approve: Approve, writable: () => boolean, profile?: string): Tool[] {
  const root = realpathSync.native(cwd)
  const pathFor = (raw: unknown) => guardProfile(checkedPath(root, raw), root, profile)
  const modify = async (args: Record<string, unknown>, run: Execution) => {
    if (!writable()) throw Error('当前角色仅可读取文件。')
    run.signal.throwIfAborted()
    const path = pathFor(args.file_path)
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
    const preview = run.name === 'edit' ? '- ' + args.old_string + '\n+ ' + args.new_string : content
    const consent = await approve(stat ? '允许修改文件？' : '允许新建文件？',
      path + '\n\n' + redactSecrets(preview.slice(0, 2400)) + (preview.length > 2400 ? '\n…' : ''), run.signal)
    run.signal.throwIfAborted()
    if (!consent) throw Error('用户未批准本次写入。')
    pathFor(path)
    if (stat ? textFile(path) !== previous : lstatSync(path, { throwIfNoEntry: false })) throw Error('文件已变动，请重新读取。')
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
    tool('list', 'List files in a workspace directory. Use . for the root.', ['path'], async args => {
      return readdirSync(pathFor(args.path), { withFileTypes: true }).filter(d => !denied(d.name) && !d.isSymbolicLink())
        .slice(0, 300).map(d => d.name + (d.isDirectory() ? '/' : '')).join('\n')
    }),
    tool('read', 'Read a UTF-8 text file in this workspace.', ['file_path'], async args =>
      redactSecrets(textFile(pathFor(args.file_path))).slice(0, 50000)),
    tool('grep', 'Find a literal substring in a text file with line numbers.', ['file_path', 'pattern'], async args =>
      redactSecrets(textFile(pathFor(args.file_path))).split('\n').flatMap((s,i) => s.includes(String(args.pattern))
        ? [String(i + 1) + ': ' + s] : []).slice(0, 100).join('\n').slice(0, 24000)),
    tool('write', 'Create or replace a UTF-8 file. Requires explicit local approval.', ['file_path', 'content'], modify),
    tool('edit', 'Replace exactly one matching string in a UTF-8 file. Requires local approval.',
      ['file_path', 'old_string', 'new_string'], modify),
  ]
}
