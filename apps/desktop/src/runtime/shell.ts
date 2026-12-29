import { existsSync, lstatSync } from 'node:fs'
import { basename, delimiter, join, resolve } from 'node:path'
import { redactSecrets } from '@cete/contracts/secret-patterns.ts'
import type { LocalTurn } from '@cete/core/runtime/agent.ts'
import { inspection } from './policy.ts'
import { listFolder, READ_LIMIT, textFile, tool, type Approve, type Execution, type Tool } from './files.ts'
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

/** Commands get the user's own environment, without what belongs to Cete itself. */
export function commandEnvironment(source = process.env): NodeJS.ProcessEnv {
  return {
    ...Object.fromEntries(Object.entries(source).filter(([name]) => !/^(?:CETE_|ELECTRON_|DEEPSEEK_API_KEY$)/i.test(name))),
    // Nobody can answer a pager or a prompt.
    PAGER: 'cat', GIT_PAGER: 'cat', GIT_TERMINAL_PROMPT: '0', NO_COLOR: '1', PYTHONIOENCODING: 'utf-8',
  }
}

// Only programs whose second word names what they do. A longer list would let one answer cover too much.
const subcommands = new Set(['git', 'npm', 'pnpm', 'yarn', 'bun', 'cargo', 'go', 'dotnet', 'mvn', 'gradle', 'make'])
const scriptRunners = new Set(['npm', 'pnpm', 'yarn', 'bun'])
/** An answer about `git push` says nothing about overwriting the remote branch or running another program. */
const forceful = /\s(?:--force\S*|--exec\S*|-[a-zA-Z]*[fxD][a-zA-Z]*|--hard|--delete|--mirror|\+\S+)(?=\s|$)|^git\s+(?:config|submodule|bisect)\b/

/** What "allow in this session" covers: the same subcommand with other arguments, or this exact command. */
export function rememberFor(command: string): string {
  const exact = command.trim()
  // Anything that chains, substitutes or redirects could hide a second command behind a familiar first word.
  if (/[;&|<>`$(){}\r\n%^]/.test(exact) || forceful.test(exact)) return exact
  const [program = '', action = '', script = ''] = exact.split(/\s+/)
  if (!subcommands.has(program) || !/^[a-z][\w:-]*$/i.test(action)) return exact
  if (!scriptRunners.has(program) || !/^(?:run|exec|x|dlx)$/.test(action)) return `${program} ${action}`
  return /^[\w@./:-]+$/.test(script) && !script.startsWith('-') ? `${program} ${action} ${script}` : exact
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
  commands: Commands
  scope: WorkspaceScope
  permits(name: string): boolean
  approve: Approve
  work: TurnWork
  /** Called when a background command ends by itself. */
  finished(run: CommandRun): void
}

export function shellTools({ shell, commands, scope, permits, approve, work, finished }: ShellTools): Tool[] {
  const approved = new Map<string, string>()
  const folder = (args: Record<string, unknown>, write = true) => {
    const { path } = scope.resolveFile(args.workdir ?? '.', write)
    if (!lstatSync(path, { throwIfNoEntry: false })?.isDirectory()) throw Error('工作目录不存在。')
    return path
  }
  const request = (args: Record<string, unknown>) => JSON.stringify([folder(args), args.command])

  const run = tool(shell.name, [
    `Run a command in the workspace. ${shell.notes} Use workdir instead of changing directory. Simple single-path reads and directory listings use the workspace file tools directly, without starting a shell.`,
    'Prefer read, glob, grep, write and edit for files. Use this for tests, builds, git and other programs.',
    'Run one program per call and keep it short, because a familiar command can be allowed for the whole session and a chain of commands cannot. Never put a secret in it. Nothing can answer a prompt, so pass flags such as --yes.',
    `A command that passes its timeout (${DEFAULT_TIMEOUT / 1000}s unless set, at most ${MAX_TIMEOUT / 1000}s) moves to the background and you are told when it ends.`,
    'Set run_in_background for servers, watchers and anything that should go on after your reply. The user sees these and can stop them, so never detach a process yourself with Start-Process, nohup or &.',
  ].join(' '), ['command'], async (args, exec) => {
    const command = String(args.command)
    const read = inspection(command, shell.name)
    if (read) {
      if (!permits(read.tool)) throw Error('未授权的工具。')
      const cwd = folder(args, false)
      const { path } = scope.resolveFile(resolve(cwd, read.path))
      const output = read.tool === 'list' ? listFolder(scope, path) : redactSecrets(textFile(path, READ_LIMIT))
      const text = output.length > RESULT_LENGTH ? output.slice(0, RESULT_LENGTH) + '\n[Truncated. Use read for the rest.]' : output
      return { value: { kind: 'foreground', cwd, exitCode: 0 }, text }
    }
    if (approved.get(exec.callId) !== request(args)) throw Error('命令在批准后发生了变化。')
    approved.delete(exec.callId)
    const started = commands.start({
      file: shell.file, args: shell.args(command), env: commandEnvironment(), command: redactSecrets(command),
      ...(typeof args.description === 'string' ? { description: args.description } : {}), cwd: folder(args), owner: work.owner,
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
    if (!command.trim()) throw Error('命令不能为空。')
    if (inspection(command, shell.name)) return
    const wanted = request(args)
    const cwd = folder(args)
    const detail = redactSecrets(command)
    if (!await approve({
      hostSessionId: exec.agent.id, callId: exec.callId, tool: shell.name, kind: 'tool', path: cwd, detail,
      truncated: detail !== command, canRemember: detail === command, rememberFor: rememberFor(command),
    }, exec.signal)) throw Error('用户未批准运行这条命令。')
    approved.set(exec.callId, wanted)
  }

  return [run, tool('command_output', 'Read what a command of this conversation has printed so far, or stop it. You are told when a command ends, so do not call this in a loop.', ['id'], async args => {
    const found = commands.find(args.id, work.owner)
    if (!found) throw Error('没有找到这条命令。它可能已经结束很久，或属于别的会话。')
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
