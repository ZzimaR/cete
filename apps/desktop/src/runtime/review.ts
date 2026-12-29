import { execFile } from 'node:child_process'
import { existsSync, lstatSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { promisify } from 'node:util'
import { redactSecrets } from '@cete/contracts/secret-patterns.ts'
import { lineView } from '@cete/core/execution/text-edit.ts'

const execute = promisify(execFile)
const git = (process.platform === 'win32'
  ? [join(process.env.ProgramFiles || 'C:\\Program Files', 'Git', 'cmd', 'git.exe')]
  : ['/usr/bin/git', '/opt/homebrew/bin/git', '/usr/local/bin/git']).find(path => existsSync(path))

/** Every line of a change starts with + or -, so file content cannot imitate this line. It is shown in any language. */
export const partialChange = '\n⋯⋯⋯\n'

/** Render the changed range, not just the beginning of the resulting file. */
export function changePreview(before: string, after: string, limit = 2000) {
  if (before === after) return 'No changes'
  const lines = (text: string) => text ? text.split('\n') : []
  const oldText = lineView(before), newText = lineView(after)
  if (oldText === newText) return 'Only line endings or the byte order mark differ'
  const old = lines(oldText), next = lines(newText)
  let start = 0, end = 0
  while (start < old.length && old[start] === next[start]) start++
  while (end < Math.min(old.length, next.length) - start && old.at(-1 - end) === next.at(-1 - end)) end++
  const deleted = old.length - start - end
  const added = next.length - start - end
  const excerpt = (text: string, count: number, marker: string) => {
    const changed = redactSecrets(text).split('\n').slice(start, start + count)
    const segment = changed.map(line => marker + ' ' + line.replace(/[\p{Cc}\p{Cf}]/gu, c =>
      c === '\t' ? '  ' : '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'))).join('\n')
    const max = deleted && added ? Math.floor(limit / 2) : limit
    return segment.length <= max ? segment : segment.slice(0, Math.floor(max * .65)) +
      partialChange + segment.slice(-Math.floor(max * .35))
  }
  return [`@@ L${start + 1} · −${deleted} / +${added} · ${Buffer.byteLength(before)} → ${Buffer.byteLength(after)} B @@`,
    excerpt(oldText, deleted, '-'), excerpt(newText, added, '+')].filter(Boolean).join('\n')
}

/** Read one local committed blob. No shell, repository discovery, external diff drivers or text conversion. */
export async function headText(root: string, path: string, signal: AbortSignal) {
  const dir = join(root, '.git')
  const metadata = lstatSync(dir, { throwIfNoEntry: false })
  if (!git || !metadata?.isDirectory() || metadata.isSymbolicLink()) {
    throw Error('请在安装 Git 后，将本地仓库根目录添加为工作目录。')
  }
  const name = relative(root, path).split(sep).join('/')
  const run = (...args: string[]) => execute(git, [
    '--no-pager', '--no-replace-objects', '--no-optional-locks',
    '--git-dir=' + dir, '--work-tree=' + root, '-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null', ...args,
  ], {
    cwd: root, signal, windowsHide: true, timeout: 5000, maxBuffer: 1024 * 1024, encoding: 'buffer',
    env: { SystemRoot: process.env.SystemRoot, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
      GIT_ALLOW_PROTOCOL: '', GIT_NO_LAZY_FETCH: '1', GIT_TERMINAL_PROMPT: '0', GIT_ATTR_NOSYSTEM: '1' },
  })
  const visible = await run('check-ignore', '--quiet', '--no-index', '--', name)
    .then(() => false, error => error.code === 1)
  if (!visible) throw Error('无法安全比较此文件，可能被 Git 忽略或仓库不可用。')
  const { stdout } = await run('cat-file', 'blob', 'HEAD:' + name).catch(() => {
    throw Error('无法读取 HEAD 中的文件，请确认文件已提交且不超过 1 MB。')
  })
  if (stdout.includes(0)) throw Error('无法比较二进制文件。')
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(stdout)
}
