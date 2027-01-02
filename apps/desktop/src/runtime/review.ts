import { execFile } from 'node:child_process'
import { existsSync, lstatSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { promisify } from 'node:util'
import { redactSecrets } from '@cete/contracts/secret-patterns.ts'
import { compareLines, lineView } from '@cete/core/execution/text-edit.ts'

const execute = promisify(execFile)
const git = (process.platform === 'win32'
  ? [join(process.env.ProgramFiles || 'C:\\Program Files', 'Git', 'cmd', 'git.exe')]
  : ['/usr/bin/git', '/opt/homebrew/bin/git', '/usr/local/bin/git']).find(path => existsSync(path))

/** Every line of a change starts with + or -, so file content cannot imitate this line. It is shown in any language. */
export const partialChange = '\n⋯⋯⋯\n'

/** Render the changed range, not just the beginning of the resulting file. */
export function changePreview(before: string, after: string, limit = 2000) {
  if (before === after) return 'No changes'
  const oldText = lineView(before), newText = lineView(after)
  if (oldText === newText) return 'Only line endings or the byte order mark differ'
  const left = redactSecrets(oldText), right = redactSecrets(newText)
  if (left === right) return 'Only redacted content changed'
  const chunks = compareLines(left, right)
  if (!chunks) return 'Comparison too large' + partialChange
  const sizes = Buffer.byteLength(before) + ' → ' + Buffer.byteLength(after) + ' B'
  const sections: string[] = []
  let line = 1, removed = 0, added = 0
  let body: string[] = []
  const flush = () => {
    if (!body.length) return
    sections.push('@@ L' + line + ' · −' + removed + ' / +' + added + ' · ' +
      sizes + ' @@\n' + body.join('\n'))
    line += removed
    removed = added = 0
    body = []
  }
  for (const chunk of chunks) {
    if (!chunk.added && !chunk.removed) { flush(); line += chunk.count; continue }
    if (chunk.added) added += chunk.count
    else removed += chunk.count
    const marker = chunk.added ? '+ ' : '- '
    for (const text of chunk.value.replace(/\n$/, '').split('\n')) {
      body.push(marker + text.replace(/[\p{Cc}\p{Cf}]/gu, c =>
        c === '\t' ? '  ' : '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')))
    }
  }
  flush()
  const text = sections.join('\n')
  return text.length <= limit ? text : text.slice(0, Math.floor(limit * .65)) + partialChange + text.slice(-Math.floor(limit * .35))
}

interface RepositoryOptions { cwd?: string; config?: string[]; timeout?: number }

/** Run Git on one local repository. No shell, repository discovery, hooks, network or settings from outside the repository. */
export function repository(root: string, signal: AbortSignal, { cwd = root, config = [], timeout = 5000 }: RepositoryOptions = {}) {
  const dir = join(root, '.git')
  const metadata = lstatSync(dir, { throwIfNoEntry: false })
  if (!git || !metadata?.isDirectory() || metadata.isSymbolicLink()) {
    throw Error('Install Git, then add the root of a local repository as a folder.')
  }
  return (...args: string[]) => execute(git, [
    '--no-pager', '--no-replace-objects', '--no-optional-locks',
    '--git-dir=' + dir, '--work-tree=' + root,
    ...['core.fsmonitor=false', 'core.hooksPath=/dev/null', ...config].flatMap(setting => ['-c', setting]), ...args,
  ], {
    cwd, signal, windowsHide: true, timeout, maxBuffer: 1024 * 1024, encoding: 'buffer',
    env: { SystemRoot: process.env.SystemRoot, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
      GIT_ALLOW_PROTOCOL: '', GIT_NO_LAZY_FETCH: '1', GIT_TERMINAL_PROMPT: '0', GIT_ATTR_NOSYSTEM: '1' },
  })
}

/** The settings that decide how files compare, and whether the repository names programs of its own. Reading them runs nothing. */
export async function gitSettings(root: string, signal: AbortSignal) {
  if (!git) throw Error('Git was not found.')
  const { stdout } = await execute(git, [
    '--git-dir=' + join(root, '.git'), 'config', '--includes', '--show-scope', '-z', '--get-regexp', '^(core|filter|gpg|pretty)\\.',
  ], {
    cwd: root, signal, windowsHide: true, timeout: 5000, maxBuffer: 1024 * 1024, encoding: 'utf8',
    env: Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^GIT_/i.test(name))),
  }).catch(error => {
    // Nothing matched.
    if (error.code === 1) return { stdout: '' }
    throw error
  })
  const fields = stdout.split('\0')
  return Array.from({ length: Math.floor(fields.length / 2) }, (_, i) => {
    const [key = '', ...value] = fields[i * 2 + 1]!.split('\n')
    return { scope: fields[i * 2]!, key, value: value.join('\n') }
  })
}

/** Resolve paths through the caller's workspace grant before reading from HEAD. */
export async function headText(root: string, path: string, signal: AbortSignal) {
  const run = repository(root, signal)
  const name = relative(root, path).split(sep).join('/')
  const visible = await run('check-ignore', '--quiet', '--no-index', '--', name)
    .then(() => false, error => error.code === 1)
  if (!visible) throw Error('This file cannot be compared safely. It may be ignored by Git, or the repository is unavailable.')
  const { stdout } = await run('cat-file', 'blob', 'HEAD:' + name).catch(() => {
    throw Error('The file could not be read from HEAD. Make sure it is committed and no larger than 1 MB.')
  })
  if (stdout.includes(0)) throw Error('Binary files cannot be compared.')
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(stdout)
}
