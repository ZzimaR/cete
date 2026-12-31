import { homedir } from 'node:os'
import { existsSync, lstatSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { redactSecrets } from '@cete/contracts/secret-patterns.ts'
import { READ_LIMIT, textFile } from './files.ts'
import { gitSettings, repository } from './review.ts'
import { protectedGlobs, type WorkspaceScope } from './workspace.ts'

const summary = /^(?:--(?:stat(?:=\d+(?:,\d+)*)?|shortstat|numstat|summary|compact-summary|name-only|name-status|no-patch)|-s)$/
const patch = /^(?:-p|-u|--patch|-U\d+|--unified=\d+|--word-diff(?:=(?:plain|porcelain|none))?)$/
const compare = /^(?:-[wbMCR]|--(?:ignore-all-space|ignore-space-change|ignore-blank-lines|minimal|patience|histogram|find-renames|no-renames|no-color|color=never|no-ext-diff|no-textconv|diff-filter=[A-Za-z]+))$/
const history = /^(?:-\d+|-n\d+|-i|--(?:max-count=\d+|skip=\d+|oneline|graph|decorate(?:=(?:short|full|auto|no))?|no-decorate|all|branches|tags|remotes|merges|no-merges|first-parent|reverse|follow|abbrev-commit|topo-order|date-order|(?:since|until|after|before|author|grep|date)=[^\0]+))$/
/** %G asks GnuPG to check a signature, which starts a program the repository can name. */
const format = /^(?:--(?:format|pretty)=(?!.*%G)[^\0]*|--pretty|--oneline|--abbrev-commit|--date=[^\0]+)$/

/** What each command may be given. Everything else, including any way to name a program or an output file, is left to the user. */
const views: Record<string, { flags: RegExp[]; revisions?: boolean; paths?: boolean }> = {
  status: { flags: [/^(?:-s|-b|-sb|-bs|-u(?:no|normal|all)?|--(?:short|branch|long|show-stash|porcelain(?:=v[12])?|ignored|untracked-files(?:=(?:no|normal|all))?))$/], paths: true },
  diff: { flags: [summary, patch, compare, /^--(?:cached|staged|merge-base)$/], revisions: true, paths: true },
  log: { flags: [summary, patch, compare, history, format], revisions: true, paths: true },
  show: { flags: [summary, patch, compare, format], revisions: true, paths: true },
  branch: { flags: [/^(?:-a|-r|-v|-vv|--(?:all|remotes|list|show-current|no-color|merged|no-merged|sort=-?[\w:]+))$/] },
  tag: { flags: [/^(?:-l|-n\d*|--(?:list|sort=-?[\w:]+))$/] },
  'rev-parse': { flags: [/^--(?:abbrev-ref|short(?:=\d+)?|show-toplevel|show-prefix|is-inside-work-tree|verify)$/], revisions: true },
  'ls-files': { flags: [/^(?:-[comds]|--(?:cached|others|modified|deleted|exclude-standard|stage))$/], paths: true },
  grep: { flags: [/^(?:-[niwFGE]+|--(?:line-number|ignore-case|word-regexp|fixed-strings|basic-regexp|extended-regexp))$/], revisions: true, paths: true },
  remote: { flags: [/^(?:-v|--verbose)$/] },
}

export interface GitView { command: string; flags: string[]; operands: string[]; paths: string[]; pattern?: string }

/** A Git command that can only print, or nothing when any part of it is not known to be one. */
export function gitView(stage: readonly string[]): GitView | undefined {
  if (stage[0] !== 'git') return
  const [command = '', ...args] = stage[1] === '--no-pager' ? stage.slice(2) : stage.slice(1)
  if (command === 'stash') return args.length === 1 && args[0] === 'list' ? { command, flags: ['list'], operands: [], paths: [] } : undefined
  const known = Object.hasOwn(views, command) ? views[command] : undefined
  if (!known) return
  const view: GitView = { command, flags: [], operands: [], paths: [] }
  for (let i = 0; i < args.length; i++) {
    let arg = args[i]!
    if (arg === '--') { view.paths = args.slice(i + 1); break }
    if (command === 'grep' && view.pattern === undefined && (arg === '-e' || !arg.startsWith('-'))) {
      view.pattern = arg === '-e' ? args[++i] : arg
      if (view.pattern === undefined || view.pattern.includes('\0')) return
      continue
    }
    if (!arg.startsWith('-')) { view.operands.push(arg); continue }
    if (/^(?:-n|--(?:max-count|skip|since|until|after|before|author|grep))$/.test(arg) && command === 'log') {
      if (args[i + 1] === undefined) return
      arg += (arg === '-n' ? '' : '=') + args[++i]
    }
    if (!known.flags.some(flag => flag.test(arg))) return
    view.flags.push(arg)
  }
  if (command === 'grep' && (view.pattern === undefined || view.operands.length > 1)) return
  if ((view.operands.length && !known.revisions && !known.paths) || (view.paths.length && !known.paths)) return
  // A followed rename may lead back to a protected file.
  if (view.flags.includes('--follow') && view.flags.some(flag => patch.test(flag))) return
  return view
}

const revision = /^[A-Za-z0-9_][\w./-]*(?:[~^]\d*|@\{(?:u|upstream|push|\d+)\})*$/

/** The repository around a folder, as long as its top is still in the workspace. */
function repositoryRoot(scope: WorkspaceScope, cwd: string) {
  for (let path = cwd; ; path = dirname(path)) {
    const root = scope.resolveFile(path).path
    const metadata = lstatSync(join(root, '.git'), { throwIfNoEntry: false })
    if (metadata) return metadata.isDirectory() ? root : undefined
    if (scope.folders.includes(root)) return
  }
}

const excluded = protectedGlobs.flatMap(name => [`:(top,exclude,icase,glob)**/${name}`, `:(top,exclude,icase,glob)**/${name}/**`])

/**
 * Get a Git command ready to run without a shell, hooks, filters, pagers or helpers. Gives nothing when the
 * repository would need one of them, or when an operand is not plainly a commit or a workspace path.
 */
export async function prepareGit(view: GitView, scope: WorkspaceScope, cwd: string, signal: AbortSignal) {
  const root = repositoryRoot(scope, cwd)
  if (!root) return
  const settings = await gitSettings(root, signal)
  if (settings.some(({ scope: from, key }) => /^(?:local|worktree)$/.test(from) && /^(?:filter|gpg|pretty)\./.test(key))) return
  const attributes = join(root, '.gitattributes')
  // Without its filter, a file kept by Git LFS looks changed.
  if (existsSync(attributes) && /\bfilter=/.test(textFile(scope.resolveFile(attributes).path, READ_LIMIT))) return
  const user = Object.fromEntries(settings.map(({ key, value }) => [key, value]))
  const ignore = user['core.excludesfile']?.replace(/^~(?=[\\/])/, homedir()) ?? join(homedir(), '.config', 'git', 'ignore')
  const config = [
    ...['core.autocrlf', 'core.eol', 'core.quotepath'].flatMap(key => user[key] === undefined ? [] : [`${key}=${user[key]}`]),
    `core.excludesFile=${ignore}`, 'color.ui=false', 'log.showSignature=false', 'diff.submodule=short', 'status.submoduleSummary=false',
  ]
  const run = repository(root, signal, { cwd, config, timeout: 20_000 })
  const isCommit = (name: string) => revision.test(name) &&
    run('rev-parse', '--verify', '--quiet', '--end-of-options', name + '^{commit}').then(() => true, () => false)

  const { command } = view
  const blob = command === 'show' && !view.flags.length && !view.paths.length && view.operands.length === 1
    ? /^([^:]+):([^:]+)$/.exec(view.operands[0]!) : null
  if (blob) {
    if (/^\.{1,2}(?:\/|$)/.test(blob[2]!) || !await isCommit(blob[1]!)) return
    scope.resolveFile(resolve(root, blob[2]!))
    return () => run('cat-file', 'blob', view.operands[0]!)
  }

  const named = [...view.paths]
  const revisions: string[] = []
  for (const operand of view.operands) {
    const exists = !!views[command]!.paths && !operand.includes(':') && existsSync(resolve(cwd, operand))
    const range = /^(.*?)\.{2,3}(.*)$/.exec(operand)
    const commit = !!views[command]!.revisions &&
      (range && !/^[\\/]/.test(range[2]!) ? (await Promise.all([range[1]! || 'HEAD', range[2]! || 'HEAD'].map(isCommit))).every(Boolean) : await isCommit(operand))
    if (command === 'grep' && (!commit || range)) return
    if (exists === commit) return
    if (commit) revisions.push(operand)
    else named.push(operand)
  }
  const paths = named.map(path => scope.resolveFile(resolve(cwd, path)).path)
  const contents = command === 'grep' || view.flags.some(flag => patch.test(flag)) ||
    ((command === 'diff' || command === 'show') && !view.flags.some(flag => summary.test(flag)))
  const files = paths.length > 0 && paths.every(path => lstatSync(path, { throwIfNoEntry: false })?.isFile())
  // The worktree can contain aliases to files that do not belong to the repository.
  if (command === 'grep' && !revisions.length && !files) return
  const hide = contents && !files
  const args = [command, ...view.flags,
    ...(['diff', 'log', 'show'].includes(command) ? ['--no-ext-diff', '--no-textconv'] : []),
    ...(command === 'grep' ? ['--no-recurse-submodules', '--full-name', '--line-number', '--null', '-I', '-e', view.pattern!] : []),
    ...(['status', 'diff'].includes(command) ? ['--ignore-submodules=all'] : []),
    // Leaving files out must not leave out the commits that touch them.
    ...(['log', 'show'].includes(command) && hide && !paths.length ? ['--full-history', '--sparse'] : []),
    ...revisions,
    ...(views[command]?.paths ? ['--', ...paths.map(path => `:(top,literal)${relative(root, path).split(sep).join('/')}`), ...hide ? excluded : []] : []),
  ]
  if (command === 'grep') return async () => {
    const { stdout } = await run(...args)
    const revision = revisions[0]
    // Git groups matches by file. Bound both blob reads and retained contents.
    let remaining = 100
    let previous: string | undefined
    let lines: string[] = []
    const matches: string[] = []
    for (const line of stdout.toString('utf8').split('\n').slice(0, -1)) {
      const [label, number, content, ...extra] = line.split('\0')
      if (!label || !number || content === undefined || extra.length || (revision && !label.startsWith(revision + ':'))) continue
      const file = revision ? label.slice(revision.length + 1) : label
      if (file !== previous) {
        if (!remaining--) {
          matches.push('[Stopped after checking 100 files. Narrow the pattern or path.]')
          break
        }
        previous = file
        try {
          const { path } = scope.resolveFile(resolve(root, file))
          const text = revision ? (await run('cat-file', 'blob', revision + ':' + file)).stdout.toString('utf8') : textFile(path, READ_LIMIT)
          // Check the whole file so searches cannot expose lines of a multi-line secret.
          lines = redactSecrets(text) === text ? text.split(/\r?\n/) : []
        } catch (error) {
          signal.throwIfAborted()
          lines = []
        }
      }
      if (lines[Number(number) - 1] === content.replace(/\r$/, '')) matches.push(`${label}:${number}:${content}`)
    }
    scope.resolveFile(cwd)
    return { stdout: Buffer.from(matches.join('\n')) }
  }
  return () => run(...args)
}
