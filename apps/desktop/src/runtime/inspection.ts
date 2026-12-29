import { lstatSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import { redactSecrets } from '@cete/contracts/secret-patterns.ts'
import { parseCommand, textView, type ShellName } from './command-line.ts'
import { listFolder, READ_LIMIT, textFile } from './files.ts'
import { gitView, prepareGit } from './git-view.ts'
import type { WorkspaceScope } from './workspace.ts'

interface InspectionContext {
  scope: WorkspaceScope
  permits(name: string): boolean
  cwd: string
  signal: AbortSignal
}

type Source = () => Promise<string>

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

/**
 * Work out a command that only looks at the workspace, and answer it with the file tools and Git. The user's
 * shell never sees it, so it needs no approval. Gives nothing for every other command, which then has to ask.
 */
export async function inspect(command: string, shell: ShellName, { scope, permits, cwd, signal }: InspectionContext) {
  const pipelines = parseCommand(command, shell)
  if (!pipelines) return
  const allow = (tool: string) => {
    if (!permits(tool)) throw Error('未授权的工具。')
  }

  const source = async (stage: string[]): Promise<Source | undefined> => {
    const folder = cwd
    const git = gitView(stage)
    if (git) {
      // Without the reading tool this stays an ordinary command that the user may still approve.
      const run = permits('read') ? await prepareGit(git, scope, folder, signal).catch(() => undefined) : undefined
      signal.throwIfAborted()
      return run && (async () => {
        const output = await run().catch(error => {
          if (error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') return { stdout: error.stdout as Buffer }
          throw Error(error.stderr?.toString().trim() || 'Git 没有完成。请缩小范围后再试。')
        })
        const text = output.stdout.toString('utf8')
        return git.command === 'remote' ? text.replace(/:\/\/[^/@\s]+@/g, '://[REDACTED]@') : text
      })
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
    const filters = rest.map(stage => textView(stage, shell))
    if (filters.some(filter => !filter || filter.files.length)) return
    const read = await source(first!)
    if (!read) return
    steps.push({ after, run: async () => filters.reduce((text, filter) => filter!.change(text), redactSecrets(await read())) })
  }

  return async () => {
    const output: string[] = []
    let failed = false
    for (const { after, run } of steps) {
      if (failed && after === '&&') continue
      try {
        output.push((await run()).replace(/\n$/, ''))
        failed = false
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
