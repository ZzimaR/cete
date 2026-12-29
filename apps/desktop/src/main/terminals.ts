import { utilityProcess, type UtilityProcess } from 'electron'
import type { TerminalOpen, TerminalState } from '@cete/contracts/desktop.ts'
import type { TerminalCommand, TerminalReply } from '../transport.ts'

const limit = 16
const text = (value: unknown, max: number) => typeof value === 'string' && value.length <= max
const size = (value: unknown, max: number) => Math.max(1, Math.min(max, Math.round(Number(value)) || 1))

/** The folder of a conversation, checked by the runtime that owns it. */
type FolderOf = (target: string, session?: string) => Promise<string | undefined>
type Tell = (channel: 'terminal:data' | 'terminal:exit', id: string, value: string | number) => void

/** The user's terminals. Only the workbench window reaches them, never an agent. The process starts with the first one. */
export class Terminals {
  private host: UtilityProcess | undefined
  private open = new Set<string>()
  private waiting = new Map<string, (state: TerminalState) => void>()

  private script: string
  private folder: FolderOf
  private tell: Tell

  constructor(script: string, folder: FolderOf, tell: Tell) {
    this.script = script
    this.folder = folder
    this.tell = tell
  }

  private start() {
    if (this.host) return this.host
    const host = utilityProcess.fork(this.script, [], { serviceName: 'Cete Terminal', stdio: 'ignore' })
    host.on('message', (reply: TerminalReply) => {
      if (reply.kind === 'data') this.tell('terminal:data', reply.id, reply.data)
      else if (reply.kind === 'exit') this.tell('terminal:exit', reply.id, reply.code)
      else {
        const { id, kind: _kind, ...state } = reply
        this.waiting.get(id)?.(state)
        this.waiting.delete(id)
      }
    })
    host.once('exit', () => {
      if (this.host === host) this.host = undefined
      for (const answer of this.waiting.values()) answer({ failed: true })
      this.waiting.clear()
      for (const id of this.open) this.tell('terminal:exit', id, 1)
      this.open.clear()
    })
    return this.host = host
  }

  private send(command: TerminalCommand) { this.host?.postMessage(command) }

  async attach({ id, target, session, cols, rows }: TerminalOpen): Promise<TerminalState> {
    if (!text(id, 100) || !text(target, 200) || (session !== undefined && !text(session, 200))) return { failed: true }
    if (!this.open.has(id) && this.open.size >= limit) return { failed: true }
    const folder = await this.folder(target, session)
    if (!folder) return { failed: true }
    this.start()
    this.open.add(id)
    this.waiting.get(id)?.({ failed: true })
    return new Promise(resolve => {
      this.waiting.set(id, resolve)
      this.send({ kind: 'open', id, folder, cols: size(cols, 1000), rows: size(rows, 500) })
    })
  }

  write(id: string, data: string) { if (this.open.has(id) && text(data, 5_000_000)) this.send({ kind: 'write', id, data }) }
  resize(id: string, cols: number, rows: number) { if (this.open.has(id)) this.send({ kind: 'resize', id, cols: size(cols, 1000), rows: size(rows, 500) }) }
  close(id: string) { if (this.open.delete(id)) this.send({ kind: 'close', id }) }
  dispose() { this.open.clear(); this.host?.kill() }
}
