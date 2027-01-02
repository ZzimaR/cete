import { lstatSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import { redactSecrets } from '@cete/contracts/secret-patterns.ts'
import { parseCommand, textView, type ShellName } from './command-line.ts'
import { listFolder, READ_LIMIT, textFile } from './files.ts'
import { gitView, prepareGit } from './git-view.ts'
import { findFiles, searchText } from './search.ts'
import type { WorkspaceScope } from './workspace.ts'

interface InspectionContext {
  scope: WorkspaceScope
  permits(name: string): boolean
  cwd: string
  signal: AbortSignal
  ripgrep?: string
}

type Source = () => Promise<string | { text: string; exitCode: number }>

function listing(stage: readonly string[], shell: ShellName) {
  const name = shell === 'pwsh' ? stage[0]!.toLowerCase() : stage[0]!
  if (name !== 'ls' && !(shell === 'pwsh' && ['get-childitem', 'gci', 'dir'].includes(name))) return
  const paths: string[] = []
  let details = false
  for (const arg of stage.slice(1)) {
    if (shell === 'pwsh' ? /^-(?:name|force|literalpath|path)$/i.test(arg) : /^(?:--|-[1aAFhl]+)$/.test(arg)) {
      details ||= shell === 'bash' && arg.includes('l')
    } else if (arg.startsWith('-')) return
    else paths.push(arg)
  }
  return paths.length > 1 ? undefined : { path: paths[0] ?? '.', details }
}

const changesFolder = (stage: readonly string[], shell: ShellName) => stage.length === 2 && !stage[1]!.startsWith('-') &&
  (stage[0] === 'cd' || (shell === 'pwsh' && /^set-location$/i.test(stage[0]!)))

function selectString(args: string[]) {
  let path: string | undefined
  let pattern: string | undefined
  let literal = false
  let ignoreCase = true
  while (args.length) {
    const option = args.shift()!.toLowerCase()
    if (option === '-simplematch') literal = true
    else if (option === '-casesensitive') ignoreCase = false
    else if (!args[0] || args[0].startsWith('-')) return
    else if ((option === '-path' || option === '-literalpath') && !path) path = args.shift()
    else if (option === '-pattern' && !pattern) pattern = args.shift()
    else return
  }
  if (!pattern || !path || /[*?\[\]]/.test(path)) return
  return { kind: 'text' as const, pattern, paths: [path], literal, ignoreCase }
}

function textSearch([name, ...args]: string[], shell: ShellName) {
  if (shell === 'pwsh' && name?.toLowerCase() === 'select-string') return selectString(args)
  if (name === 'find' && shell === 'bash') {
    const path = args[0]?.startsWith('-') ? '.' : args.shift()
    if (!path || args.shift() !== '-type' || args.shift() !== 'f') return
    if (args.length && (args.length !== 2 || !['-name', '-iname'].includes(args[0]!) || !args[1] || /[\\/]/.test(args[1]))) return
    return { kind: 'files' as const, path, pattern: args[1] ?? '**/*', ignoreCase: args[0] === '-iname' }
  }
  if (name !== 'rg' && name !== 'grep') return
  const flags = new Set<string>()
  const supported = name === 'rg' ? /^-[nFiSH]+$/ : /^-[nFirREHI]+$/
  const paths: string[] = []
  let files = false
  let include: string | undefined
  let pattern: string | undefined
  let positional = false
  while (args.length) {
    const arg = args.shift()!
    if (positional || !arg.startsWith('-')) {
      if (arg.startsWith('-') && (files || pattern !== undefined)) return
      if (files || pattern !== undefined) paths.push(arg)
      else pattern = arg
    } else if (arg === '--') positional = true
    else if (arg === '-e' && pattern === undefined && args.length) pattern = args.shift()
    else if (name === 'rg' && arg === '--files') files = true
    else if (name === 'rg' && (arg === '-g' || arg === '--glob' || arg.startsWith('--glob='))) {
      if (include) return
      include = arg === '--glob' || arg === '-g' ? args.shift() : arg.slice(7)
      if (!include || /^[!-]/.test(include)) return
    } else if (supported.test(arg)) {
      for (const flag of arg.slice(1)) flags.add(flag)
    } else if (arg === '--ignore-case') flags.add('i')
    else if (arg === '--fixed-strings') flags.add('F')
    else if (name === 'rg' && arg === '--smart-case') flags.add('S')
    else if (name === 'rg' && (arg === '--hidden' || arg === '--no-heading')) continue
    else if (name === 'grep' && arg === '--recursive') continue
    else if (arg !== '--line-number' && arg !== '--with-filename') return
  }
  if (files) {
    if (flags.size || pattern !== undefined || paths.length > 1) return
    return { kind: 'files' as const, pattern: include ?? '**/*', path: paths[0] ?? '.', ignoreCase: false }
  }
  if (!pattern || (include && /[\\/]/.test(include)) || paths.length > 20 || (flags.has('S') && flags.has('i'))) return
  return { kind: 'text' as const, pattern, include, paths,
    literal: flags.has('F'), ignoreCase: flags.has('i'), smartCase: flags.has('S') }
}

/**
 * Work out a command that only looks at the workspace, and answer it with the file tools and Git. The user's
 * shell never sees it, so it needs no approval. Gives nothing for every other command, which then has to ask.
 */
export async function inspect(command: string, shell: ShellName, { scope, permits, cwd, signal, ripgrep }: InspectionContext) {
  const pipelines = parseCommand(command, shell)
  if (!pipelines) return
  const allow = (tool: string) => {
    if (!permits(tool)) throw Error('This tool is not allowed.')
  }

  const source = async (stage: string[], rest: string[][]): Promise<Source | undefined> => {
    const folder = cwd
    const git = gitView(stage)
    if (git) {
      if (git.command === 'grep') {
        allow('read')
        allow('grep')
      }
      // Without the reading tool this stays an ordinary command that the user may still approve.
      const run = permits('read') ? await prepareGit(git, scope, folder, signal).catch(() => undefined) : undefined
      signal.throwIfAborted()
      return run && (async () => {
        const output = await run().catch(error => {
          if (git.command === 'grep' && error.code === 1 && !error.stderr?.length) return { stdout: Buffer.alloc(0) }
          if (git.command === 'grep' || error.code !== 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') {
            throw Error(error.stderr?.toString().trim() || 'Git did not finish. Try a smaller scope.')
          }
          return { stdout: error.stdout as Buffer }
        })
        const text = output.stdout.toString('utf8')
        if (git.command === 'grep') return { text, exitCode: text ? 0 : 1 }
        return git.command === 'remote' ? text.replace(/:\/\/[^/@\s]+@/g, '://[REDACTED]@') : text
      })
    }
    const search = textSearch(stage, shell)
    if (search?.kind === 'files' && ripgrep) {
      const filter = rest[0] && textSearch(rest[0], shell)
      if (filter) {
        if (filter.kind !== 'text' || filter.paths.length || ('include' in filter && filter.include)) return
        rest.shift()
      }
      return async () => {
        allow('glob')
        if (filter) allow('grep')
        const files = await findFiles(scope, ripgrep, resolve(folder, search.path), search.pattern, signal, filter, search.ignoreCase)
        return { text: files.join('\n'), exitCode: files.length ? 0 : 1 }
      }
    }
    if (search?.kind === 'text' && ripgrep) return async () => {
      allow('grep')
      allow('read')
      const results = []
      for (const path of search.paths.length ? search.paths : ['.']) {
        results.push(await searchText(scope, ripgrep, { ...search, path: resolve(folder, path) }, signal))
      }
      const hits = results.filter(result => result.matched)
      return { text: hits.map(hit => hit.text).join('\n\n'), exitCode: hits.length ? 0 : 1 }
    }
    const list = listing(stage, shell)
    if (list) return async () => {
      allow('list')
      const { path } = scope.resolveFile(resolve(folder, list.path))
      return lstatSync(path, { throwIfNoEntry: false })?.isFile() ? basename(path) : listFolder(scope, path, list.details)
    }
    const view = textView(stage, shell)
    if (view?.files.length) return async () => {
      allow('read')
      return view.files.map(file => view.change(redactSecrets(textFile(scope.resolveFile(resolve(folder, file)).path, READ_LIMIT)))).join('\n')
    }
    const name = stage[0]!.toLowerCase()
    if (stage.length === 1 && (stage[0] === 'pwd' || (shell === 'pwsh' && name === 'get-location'))) return async () => folder
    if ((stage[0] === 'echo' || (shell === 'pwsh' && (name === 'write-output' || name === 'write-host'))) && !/^-[a-z]/i.test(stage[1] ?? '')) {
      return async () => stage.slice(1).join(' ')
    }
  }

  const steps: { after?: ';' | '&&'; run: Source }[] = []
  for (const { after, stages } of pipelines) {
    const [first, ...rest] = stages
    if (changesFolder(first!, shell) && !rest.length) {
      try { cwd = scope.resolveFile(resolve(cwd, first![1]!)).path } catch { return }
      if (!lstatSync(cwd, { throwIfNoEntry: false })?.isDirectory()) return
      steps.push({ after, run: async () => '' })
      continue
    }
    const read = await source(first!, rest)
    if (!read) return
    const filters = rest.map(stage => textView(stage, shell))
    if (filters.some(filter => !filter || filter.files.length)) return
    steps.push({ after, run: async () => {
      const result = await read()
      const text = typeof result === 'string' ? result : result.text
      return { text: filters.reduce((value, filter) => filter!.change(value), redactSecrets(text)),
        exitCode: typeof result === 'string' || filters.length ? 0 : result.exitCode }
    } })
  }

  return async () => {
    const output: string[] = []
    let failed = false
    for (const { after, run } of steps) {
      if (failed && after === '&&') continue
      try {
        const result = await run()
        output.push((typeof result === 'string' ? result : result.text).replace(/\n$/, ''))
        failed = typeof result !== 'string' && result.exitCode !== 0
      } catch (error) {
        signal.throwIfAborted()
        if (steps.length === 1) throw error
        output.push(error instanceof Error ? error.message : String(error))
        failed = true
      }
    }
    return { text: output.filter(Boolean).join('\n'), exitCode: failed ? 1 : 0 }
  }
}
