import { spawn } from 'node:child_process'
import { lstatSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { redactSecrets } from '@cete/contracts/secret-patterns.ts'
import { lineView } from '@cete/core/execution/text-edit.ts'
import { READ_LIMIT, textFile, tool, type Tool } from './files.ts'
import type { WorkspaceScope } from './workspace.ts'

const TIMEOUT = 20_000
const MAX_FILES = 200
const MAX_MATCHES = 100
/** Results that are protected or unreadable are dropped later, so collect more than are shown. */
const MAX_RAW_MATCHES = 5000
const LINE_LENGTH = 500

// Respect .gitignore in every folder, but not settings from outside the workspace.
const common = ['--no-config', '--no-messages', '--color=never', '--hidden', '--no-require-git', '--no-ignore-global',
  '--path-separator=/']

/** Run ripgrep without a shell and yield its output lines. */
async function* ripgrep(rg: string, args: string[], cwd: string, signal: AbortSignal, input = '') {
  const timeout = AbortSignal.timeout(TIMEOUT)
  const child = spawn(rg, [...common, ...args], {
    cwd, signal: AbortSignal.any([signal, timeout]), windowsHide: true, env: { SystemRoot: process.env.SystemRoot },
  })
  const closed = new Promise<void>((resolve, reject) => {
    child.on('error', reject)
    child.on('close', () => resolve())
  })
  closed.catch(() => {})
  let problem = ''
  child.stderr.setEncoding('utf8').on('data', text => { problem = (problem + text).slice(0, 500) })
  // The process may exit before it has read all input.
  child.stdin.on('error', () => {})
  child.stdin.end(input)
  try {
    yield* createInterface({ input: child.stdout, crlfDelay: Infinity })
    await closed
  } catch (error) {
    if (timeout.aborted && !signal.aborted) throw Error('The search timed out. Choose a smaller folder.')
    throw error
  } finally {
    child.kill()
  }
  if (problem) throw Error('Invalid search: ' + problem.trim())
}

/** Translate a glob into a ripgrep expression, which runs in linear time. Without a slash it matches names in any folder. */
function globExpression(glob: string) {
  const path = glob.replaceAll('\\', '/').replace(/^\.\//, '')
  if (/^(?:[a-z]:|\/|\.\.\/)/i.test(path)) throw Error('The pattern must be relative. Put the folder in path.')
  let depth = 0
  const body = (path.includes('/') ? path : '**/' + path).replace(/\*\*\/|\*\*|\[!?[^\]/]+\]|[^]/gu, part => {
    if (part === '**/') return '(?:.*/)?'
    if (part === '**') return '.*'
    if (part === '*') return '[^/]*'
    if (part === '?') return '[^/]'
    if (part === '{') { depth++; return '(?:' }
    if (part === '}' && depth) { depth--; return ')' }
    if (part === ',' && depth) return '|'
    if (part.length > 1 && part.startsWith('[')) {
      const negated = part[1] === '!'
      return (negated ? '[^' : '[') + part.slice(negated ? 2 : 1, -1).replace(/[\\[\]^&~]/g, '\\$&') + ']'
    }
    return part.replace(/[\\.+*?()|[\]{}^$#&~-]/, '\\$&')
  })
  return `^${body}$`
}

interface SearchPattern {
  pattern: string
  literal?: boolean
  ignoreCase?: boolean
  smartCase?: boolean
}

function matchArgs({ pattern, literal, ignoreCase, smartCase }: SearchPattern) {
  return ['--regexp=' + pattern, ...(literal ? ['--fixed-strings'] : []),
    ...(ignoreCase ? ['--ignore-case'] : smartCase ? ['--smart-case'] : [])]
}

export async function findFiles(scope: WorkspaceScope, rg: string, target: unknown, pattern: string, signal: AbortSignal,
  filter?: SearchPattern, ignoreCase = true) {
  const { path: cwd } = scope.resolveFile(target)
  if (!lstatSync(cwd).isDirectory()) throw Error('path must be a folder.')
  const expression = globExpression(pattern)
  const files = await Array.fromAsync(ripgrep(rg, ['--files', '--glob=!.git', '--sort=path'], cwd, signal))
  // Apply a piped filename search before the display limit, even in large workspaces.
  const names = filter ? await Array.fromAsync(ripgrep(rg, [...matchArgs(filter), '-'], cwd, signal, files.join('\n'))) : files
  const found: string[] = []
  let partial = false
  for await (const file of ripgrep(rg, [...matchArgs({ pattern: expression, ignoreCase }), '-'], cwd, signal, names.join('\n'))) {
    if (found.length === MAX_FILES) { partial = true; break }
    try { found.push(scope.displayPath(scope.resolveFile(join(cwd, file)).path)) } catch { /* Protected or linked. */ }
  }
  scope.resolveFile(cwd)
  if (partial) found.push(`[Stopped at ${MAX_FILES} files. Narrow the pattern or path.]`)
  return found
}

function globTool(scope: WorkspaceScope, rg: string): Tool {
  return tool('glob', 'Find files by name, for example **/*.ts or docs/*.md. Skips files ignored by Git. ' +
    'Searches the primary folder unless path names another one.', ['pattern'], async (args, run) => {
    const found = await findFiles(scope, rg, args.path ?? '.', String(args.pattern), run.signal)
    return found.join('\n') || 'No files found'
  }, { path: { type: 'string', description: 'Folder to search.' } })
}

export async function searchText(scope: WorkspaceScope, rg: string, query: SearchPattern & {
  path?: unknown; include?: string
}, signal: AbortSignal) {
  const { path: target, include } = query
  const { path } = scope.resolveFile(target ?? '.')
  const folder = lstatSync(path).isDirectory()
  const cwd = folder ? path : dirname(path)
  if (include && /[\\/]/.test(include)) throw Error('include matches file names only. Put the folder in path.')
  // Matched text is read from the redacted file below. Only line numbers are taken from ripgrep.
  const match = ['--line-number', '--max-columns=1', '--crlf', `--max-count=${MAX_MATCHES + 1}`, ...matchArgs(query)]
  const hits = new Map<string, number[]>()
  let raw = 0
  // A type filter keeps .gitignore in force. A glob filter would override it.
  for await (const line of ripgrep(rg, [...match, '--with-filename', '--null', '--sort=path', '--glob=!.git',
    `--max-filesize=${READ_LIMIT}`, ...(include ? ['--type-add=include:' + include, '--type=include'] : []),
    '--', folder ? './' : './' + basename(path)], cwd, signal)) {
    const [, file, number] = /^(.*)\0(\d+):/.exec(line) ?? []
    if (!file) continue
    hits.set(file, [...hits.get(file) ?? [], Number(number)])
    if (++raw === MAX_RAW_MATCHES) break
  }
  const sections: string[] = []
  let shown = 0
  let skipped = 0
  for (const [file, found] of hits) {
    if (shown === MAX_MATCHES) break
    let actual: string
    try { actual = scope.resolveFile(join(cwd, file)).path } catch { continue }
    let text: string
    try { text = lineView(textFile(actual, READ_LIMIT)) } catch { skipped++; continue }
    const safe = redactSecrets(text)
    // Match a file with secrets again after redaction. Otherwise a pattern could reveal a secret piece by piece.
    const numbers = safe === text ? found
      : (await Array.fromAsync(ripgrep(rg, [...match, '-'], cwd, signal, safe))).map(line => parseInt(line))
    const lines = safe.split('\n')
    const visible = numbers.slice(0, MAX_MATCHES - shown).map(number => {
      const line = lines[number - 1] ?? ''
      return `${number}: ${line.length > LINE_LENGTH ? line.slice(0, LINE_LENGTH) + ' [cut]' : line}`
    })
    if (!visible.length) continue
    shown += visible.length
    sections.push([scope.displayPath(actual), ...visible].join('\n'))
  }
  scope.resolveFile(path)
  if (shown === MAX_MATCHES) sections.push(`[Stopped at ${MAX_MATCHES} matches. Narrow the pattern, path or include.]`)
  if (skipped) sections.push(`[Skipped ${skipped} matching files that are not UTF-8 text.]`)
  return { text: sections.join('\n\n') || 'No matches found', matched: shown > 0 }
}

function grepTool(scope: WorkspaceScope, rg: string): Tool {
  return tool('grep', 'Search file contents with a regular expression (Rust syntax) and return line numbers. Skips binary files and files ' +
    'ignored by Git. Searches the primary folder unless path names another folder or a file.', ['pattern'], async (args, run) =>
    (await searchText(scope, rg, { pattern: String(args.pattern), path: args.path, include: args.include as string | undefined }, run.signal)).text, {
    path: { type: 'string', description: 'Folder or file to search.' },
    include: { type: 'string', description: 'File name filter, for example *.{ts,tsx}.' },
  })
}

/** Search tools for the folders of one turn. `rg` is the path of the ripgrep binary. */
export function searchTools(scope: WorkspaceScope, rg: string): Tool[] {
  return [globTool(scope, rg), grepTool(scope, rg)]
}
