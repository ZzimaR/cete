import { spawn, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { redactSecrets } from '@cete/contracts/secret-patterns.ts'
import type { TerminalEntry } from '@cete/contracts/desktop.ts'
import type { RunningCommand } from '@cete/contracts/types.ts'
import type { LocalTurn } from '@cete/core/runtime/agent.ts'

/** Memory used by one command's output. The beginning and the newest part are kept. */
const HEAD_LENGTH = 100_000
const TAIL_LENGTH = 1_000_000
/** Finished commands a conversation can still look up. */
const KEEP_FINISHED = 20
/** Streams held open by something the command started must not keep it "running". */
const DRAIN_MS = 500

class OutputLog {
  private head = ''
  private tail = ''
  private dropped = 0

  add(text: string) {
    const room = HEAD_LENGTH - this.head.length
    this.head += text.slice(0, Math.max(0, room))
    this.tail += text.slice(Math.max(0, room))
    const excess = this.tail.length - TAIL_LENGTH
    // Trim in blocks, so a chatty command does not copy the whole text for every line.
    if (excess > TAIL_LENGTH / 4) {
      this.dropped += excess
      this.tail = this.tail.slice(excess)
    }
  }

  get text() {
    return this.head + (this.dropped ? `\n[${this.dropped} characters of output were not kept]\n` : '') + this.tail
  }
}

export interface CommandInput {
  /** The program and its arguments. The shell decides how `command` becomes these. */
  file: string
  args: string[]
  env: NodeJS.ProcessEnv
  command: string
  description?: string
  cwd: string
  owner: LocalTurn
}

export class CommandRun {
  readonly id = 'cmd-' + randomUUID().slice(0, 8)
  readonly startedAtMs = Date.now()
  readonly input: CommandInput
  readonly done: Promise<void>
  endedAtMs?: number
  exitCode?: number
  /** It was ended from outside instead of finishing by itself. */
  stopped = false
  private readonly child: ChildProcess
  private readonly output = new OutputLog()
  private readonly streams = { stdout: '', stderr: '' }

  constructor(input: CommandInput) {
    this.input = input
    const child = this.child = spawn(input.file, input.args, {
      cwd: input.cwd, env: input.env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
      // Its own group, so stopping it also stops what it started.
      detached: process.platform !== 'win32',
    })
    for (const name of ['stdout', 'stderr'] as const) {
      const decoder = new TextDecoder()
      child[name]!.on('data', (chunk: Buffer) => {
        const text = decoder.decode(chunk, { stream: true })
        this.output.add(text)
        this.streams[name] = (this.streams[name] + text).slice(-4000)
      })
      child[name]!.on('error', () => {})
    }
    this.done = new Promise(resolve => {
      const finish = (code: number | null) => {
        if (this.endedAtMs !== undefined) return
        this.endedAtMs = Date.now()
        this.exitCode = code ?? undefined
        child.stdout!.destroy()
        child.stderr!.destroy()
        resolve()
      }
      child.once('error', error => {
        this.output.add(`Could not start the shell: ${error.message}`)
        finish(null)
      })
      child.once('close', finish)
      child.once('exit', code => setTimeout(finish, DRAIN_MS, code))
    })
  }

  get running() { return this.endedAtMs === undefined }
  get text() { return this.output.text }
  /** The end of each stream, as evidence for a delivery check. */
  get stdout() { return this.streams.stdout }
  get stderr() { return this.streams.stderr }

  async stop() {
    if (!this.running || this.stopped) return this.done
    this.stopped = true
    const { pid } = this.child
    if (pid !== undefined) {
      if (process.platform === 'win32') {
        await new Promise<void>(resolve => {
          const killer = spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
          killer.once('error', () => { this.child.kill(); resolve() })
          killer.once('close', () => resolve())
        })
      } else {
        try { process.kill(-pid, 'SIGTERM') } catch { this.child.kill() }
        setTimeout(() => { if (this.running) try { process.kill(-pid, 'SIGKILL') } catch {} }, 3000).unref()
      }
    }
    return this.done
  }
}

const sameConversation = (a: LocalTurn, b: LocalTurn) =>
  a.targetId === b.targetId && a.sessionId === b.sessionId && a.botId === b.botId

/** Every command started on this machine, across conversations. A command can outlive the reply that started it. */
export class Commands {
  private readonly runs = new Map<string, CommandRun>()
  private readonly background = new Set<string>()

  start(input: CommandInput): CommandRun {
    const run = new CommandRun(input)
    this.runs.set(run.id, run)
    void run.done.then(() => this.forgetOldest(run.input.owner))
    return run
  }

  /** Show it to the user from now on, with a way to stop it. */
  keep(run: CommandRun) { if (run.running) this.background.add(run.id) }

  /** An agent sees the commands of its own conversation only. */
  find(id: unknown, owner: LocalTurn): CommandRun | undefined {
    const run = typeof id === 'string' ? this.runs.get(id) : undefined
    return run && sameConversation(run.input.owner, owner) ? run : undefined
  }

  history(targetId: string, sessionId?: string): TerminalEntry[] {
    return [...this.runs.values()].filter(({ input: { owner } }) =>
      owner.targetId === targetId && owner.sessionId === sessionId).slice(-KEEP_FINISHED).reverse().map(run => ({
      id: run.id, running: run.running, exitCode: run.exitCode,
      command: redactSecrets(run.input.command), output: redactSecrets(run.text).slice(-24000),
    }))
  }

  list(): RunningCommand[] {
    return [...this.runs.values()].filter(run => run.running && this.background.has(run.id)).map(run => {
      const { command, description, owner: { targetId, sessionId, botId } } = run.input
      return { id: run.id, command, ...(description ? { description } : {}), targetId, ...(sessionId ? { sessionId } : {}), botId,
        startedAtMs: run.startedAtMs }
    })
  }

  stop(id: string): boolean {
    const run = this.runs.get(id)
    if (!run?.running) return false
    void run.stop()
    return true
  }

  get active() { return [...this.runs.values()].some(run => run.running) }

  async dispose() {
    await Promise.all([...this.runs.values()].filter(run => run.running).map(run => run.stop()))
  }

  private forgetOldest(owner: LocalTurn) {
    const finished = [...this.runs.values()].filter(run => !run.running && sameConversation(run.input.owner, owner))
    for (const run of finished.slice(0, -KEEP_FINISHED)) {
      this.runs.delete(run.id)
      this.background.delete(run.id)
    }
  }
}
