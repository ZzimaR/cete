import { existsSync, lstatSync } from 'node:fs'
import { basename, delimiter, join } from 'node:path'
import { redactSecrets } from '@cete/contracts/secret-patterns.ts'
import type { LocalTurn } from '@cete/core/runtime/agent.ts'
import { rememberFor } from './command-grants.ts'
import { inspect } from './inspection.ts'
import { tool, type Approve, type Execution, type Tool } from './files.ts'
import type { CommandRun, Commands } from './commands.ts'
import type { WorkspaceScope } from './workspace.ts'

const MINUTE = 60_000
const DEFAULT_TIMEOUT = 2 * MINUTE
export const MAX_TIMEOUT = 10 * MINUTE
const RESULT_LENGTH = 30_000
const PAGE_LENGTH = 50_000

export interface Shell {
  /** Also the tool name, so a model knows which syntax to write. */
  name: 'pwsh' | 'bash'
  file: string
  notes: string
  args(command: string): string[]
}

function onPath(names: string[]) {
  for (const dir of (process.env.PATH ?? '').split(delimiter)) {
    for (const name of names) {
      const path = dir && join(dir, name)
      if (path && existsSync(path)) return path
    }
  }
}

// PowerShell reports only whether the last command worked. Pass on the real exit code of a program. Windows
// PowerShell also calls a program failed when it merely wrote to a redirected error stream.
const powershellExit = [
  '$__ok = $?',
  'if ($__ok) { exit 0 }',
  'if ($LASTEXITCODE) { exit $LASTEXITCODE }',
  "if ($LASTEXITCODE -eq 0 -and $Error.Count -and $Error[0].FullyQualifiedErrorId -like 'NativeCommandError*') { exit 0 }",
  'exit 1',
].join('; ')

export function findShell(platform = process.platform): Shell {
  if (platform === 'win32') {
    const modern = onPath(['pwsh.exe'])
    return {
      name: 'pwsh',
      file: modern ?? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32\\WindowsPowerShell\\v1.0\\powershell.exe'),
      notes: modern ? 'The shell is PowerShell 7.'
        : 'The shell is Windows PowerShell 5.1. It has no && or ||, so join commands with ; or test $?. Pass -Encoding utf8 when a cmdlet writes a file.',
      args: command => ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command',
        'try { [Console]::OutputEncoding = $OutputEncoding = New-Object System.Text.UTF8Encoding $false } catch {}\n' +
        "$ProgressPreference = 'SilentlyContinue'\n" + command + '\n' + powershellExit],
    }
  }
  const preferred = process.env.SHELL
  const file = preferred && /\/(?:bash|zsh)$/.test(preferred) && existsSync(preferred) ? preferred
    : onPath(['bash']) ?? '/bin/sh'
  return { name: 'bash', file, notes: `The shell is ${basename(file)}.`, args: command => ['-c', command] }
}

/** The user's own environment, without what belongs to Cete itself. */
export function userEnvironment(source = process.env): Record<string, string> {
  return Object.fromEntries(Object.entries(source).filter((entry): entry is [string, string] =>
    entry[1] !== undefined && !/^(?:CETE_|ELECTRON_|DEEPSEEK_API_KEY$)/i.test(entry[0])))
}

export function commandEnvironment(source = process.env): NodeJS.ProcessEnv {
  return {
    ...userEnvironment(source),
    // Nobody can answer a pager or a prompt.
    PAGER: 'cat', GIT_PAGER: 'cat', GIT_TERMINAL_PROMPT: '0', NO_COLOR: '1', PYTHONIOENCODING: 'utf-8',
  }
}

/** The beginning says what ran and the end says how it went, so cut the middle. */
function shortened(run: CommandRun) {
  const text = redactSecrets(run.text).trimEnd()
  if (text.length <= RESULT_LENGTH) return text
  const head = text.slice(0, RESULT_LENGTH / 5)
  const tail = text.slice(-RESULT_LENGTH * 4 / 5)
  return `${head}\n[${text.length - RESULT_LENGTH} characters left out. Read them with command_output, id ${run.id}, offset ${head.length}.]\n${tail}`
}

function outcome(run: CommandRun) {
  const seconds = Math.round(((run.endedAtMs ?? Date.now()) - run.startedAtMs) / 1000)
  if (run.running) return `[still running after ${seconds}s, id ${run.id}]`
  if (run.stopped) return `[stopped after ${seconds}s]`
  return run.exitCode === undefined ? '[did not finish]' : `[exit code ${run.exitCode}, ${seconds}s]`
}

export const commandReport = (run: CommandRun) => [shortened(run), outcome(run)].filter(Boolean).join('\n')

/** How the running reply takes part in work that goes on beside it. */
export interface TurnWork {
  owner: LocalTurn
  /** Work the reply must wait for. What it resolves to is given to the model. */
  hold(work: Promise<string>): void
  /** The user is not waiting in vain while this runs. */
  keepAlive<T>(work: Promise<T>): Promise<T>
}

interface ShellTools {
  shell: Shell
  ripgrep?: string
  commands: Commands
  scope: WorkspaceScope
  permits(name: string): boolean
  approve: Approve
  work: TurnWork
  /** Called when a background command ends by itself. */
  finished(run: CommandRun): void
}

export function shellTools({ shell, ripgrep, commands, scope, permits, approve, work, finished }: ShellTools): Tool[] {
  const approved = new Map<string, { request: string; view?: Awaited<ReturnType<typeof inspect>> }>()
  const folder = (args: Record<string, unknown>, write = true) => {
    const { path } = scope.resolveFile(args.workdir ?? '.', write)
    if (!lstatSync(path, { throwIfNoEntry: false })?.isDirectory()) throw Error('The working folder does not exist.')
    return path
  }
  const request = (args: Record<string, unknown>) => JSON.stringify([folder(args, false), args.command])

  const run = tool(shell.name, [
    `Run a command in the workspace. ${shell.notes} Use workdir instead of changing directory. `,
    'Use read, glob, grep, write and edit for files. Use this for tests, builds, git and other programs. If the user rules out shell commands, do not call this tool, even for inspection.',
    'Looking runs at once, without asking: git status, diff, log, show, branch and git grep at a commit or on named files, simple rg, rg --files and grep searches, and listing or printing workspace files, optionally cut with head, tail or Select-Object. Use the grep tool to search the current workspace. Protected files are left out. Variables, wildcards, scripts and redirections make a command need approval, so leave them out when you only look.',
    'Run one program per call and keep it short, so the user can approve each operation separately. The user can allow a kind of command, such as pnpm test, for the session, so call it the same plain way each time. Never put a secret in it. Nothing can answer a prompt, so pass flags such as --yes.',
    `A command that passes its timeout (${DEFAULT_TIMEOUT / 1000}s unless set, at most ${MAX_TIMEOUT / 1000}s) moves to the background and you are told when it ends.`,
    'Set run_in_background for servers, watchers and anything that should go on after your reply. The user sees these and can stop them, so never detach a process yourself with Start-Process, nohup or &.',
  ].join(' '), ['command'], async (args, exec) => {
    const command = String(args.command)
    const consent = approved.get(exec.callId)
    approved.delete(exec.callId)
    if (consent?.request !== request(args)) throw Error('The command changed after approval.')
    if (consent.view) {
      const { text, exitCode } = await consent.view()
      return { value: { kind: 'foreground', cwd: folder(args, false), exitCode },
        text: text.length > RESULT_LENGTH ? text.slice(0, RESULT_LENGTH) + '\n[Truncated. Ask for a smaller part.]' : text }
    }
    const started = commands.start({
      file: shell.file, args: shell.args(command), env: commandEnvironment(), command: redactSecrets(command),
      ...(typeof args.description === 'string' ? { description: redactSecrets(args.description) } : {}), cwd: folder(args), owner: work.owner,
    })
    const background = (note: string) => {
      commands.keep(started)
      return { value: { kind: 'background', cwd: started.input.cwd, jobId: started.id },
        text: [shortened(started), outcome(started), note].filter(Boolean).join('\n') }
    }
    if (args.run_in_background) {
      // A wrong command usually fails at once. Say so now instead of later.
      await Promise.race([started.done, new Promise(resolve => setTimeout(resolve, 1000))])
      if (started.running) {
        void started.done.then(() => { if (!started.stopped) finished(started) })
        return background(work.owner.resumable
          ? 'It keeps running after your reply. You are told when it ends, so do not poll it.'
          : 'It keeps running after your reply. Check it with command_output when you need to.')
      }
    } else {
      const limit = Math.min(MAX_TIMEOUT, Number(args.timeout ?? 0) || DEFAULT_TIMEOUT)
      const stop = () => { void started.stop() }
      exec.signal.addEventListener('abort', stop, { once: true })
      const { promise: late, resolve } = Promise.withResolvers<void>()
      const timer = setTimeout(resolve, limit)
      await work.keepAlive(Promise.race([started.done, late]))
      clearTimeout(timer)
      if (started.running) {
        // The reply waits for it, within reason. After that it counts as any other background command.
        work.hold(work.keepAlive(settleWithin(started, MAX_TIMEOUT - limit)).then(ended => {
          exec.signal.removeEventListener('abort', stop)
          if (ended) return `[Command finished] ${started.input.command}\n${commandReport(started)}`
          void started.done.then(() => { if (!started.stopped) finished(started) })
          return `[Command still running] ${started.input.command}\nIt has run for ${MAX_TIMEOUT / MINUTE} minutes. Tell the user what is running, or stop it with command_output.`
        }))
        return background('It passed its timeout and moved to the background. Go on with other work, or end your reply to wait. You are told when it ends, so do not poll it.')
      }
      exec.signal.removeEventListener('abort', stop)
    }
    exec.signal.throwIfAborted()
    return {
      value: {
        kind: 'foreground', cwd: started.input.cwd, exitCode: started.exitCode, stopped: started.stopped || undefined,
        stdout: { text: started.stdout }, stderr: { text: started.stderr },
      },
      text: commandReport(started),
    }
  }, {
    description: { type: 'string', description: 'What the command does, in a few words. The user sees it, so write it in the language of their request.' },
    workdir: { type: 'string', description: 'Folder to run in. Defaults to the primary folder.' },
    timeout: { type: 'integer', minimum: 1000, description: 'Milliseconds before the command moves to the background.' },
    run_in_background: { type: 'boolean', description: 'Start it and return at once.' },
  })
  run.output = { render: (_args, result) => [{ text: (result as { text: string }).text }] }
  run.authorize = async (args, exec: Execution) => {
    const command = String(args.command)
    if (!command.trim()) throw Error('The command cannot be empty.')
    const wanted = request(args)
    const view = await inspect(command, shell.name, { scope, permits, cwd: folder(args, false), signal: exec.signal, ripgrep })
    if (view) {
      approved.set(exec.callId, { request: wanted, view })
      return
    }
    const cwd = folder(args)
    const detail = redactSecrets(command)
    const kind = detail === command ? rememberFor(command, shell.name) : undefined
    if (!await approve({
      hostSessionId: exec.agent.id, callId: exec.callId, tool: shell.name, kind: 'tool', path: cwd, detail,
      truncated: detail !== command, canRemember: kind !== undefined, rememberFor: kind,
    }, exec.signal)) throw Error('The user did not approve running this command.')
    approved.set(exec.callId, { request: wanted })
  }

  return [run, tool('command_output', 'Read what a command of this conversation has printed so far, or stop it. You are told when a command ends, so do not call this in a loop.', ['id'], async args => {
    const found = commands.find(args.id, work.owner)
    if (!found) throw Error('This command was not found. It may have ended earlier or belong to another session.')
    if (args.stop === true) await found.stop()
    if (args.offset === undefined) return commandReport(found)
    const text = redactSecrets(found.text)
    const page = text.slice(Number(args.offset), Number(args.offset) + PAGE_LENGTH)
    const end = Number(args.offset) + page.length
    return [page, end < text.length ? `[Characters ${args.offset}-${end} of ${text.length}. Continue with offset=${end}.]` : outcome(found)].join('\n')
  }, {
    offset: { type: 'integer', minimum: 0, description: 'First character to read, for output that was left out.' },
    stop: { type: 'boolean', description: 'Stop the command.' },
  })]
}

async function settleWithin(run: CommandRun, ms: number) {
  let timer: ReturnType<typeof setTimeout> | undefined
  await Promise.race([run.done, new Promise(resolve => { timer = setTimeout(resolve, Math.max(0, ms)) })])
  clearTimeout(timer)
  return !run.running
}
