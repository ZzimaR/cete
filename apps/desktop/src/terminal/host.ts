// The user's own terminals run in a process of their own, so a crash there cannot touch agents or the window.
import { spawn, type IPty } from 'node-pty'
import { terminalHistory, type TerminalCommand, type TerminalReply } from '../transport.ts'
import { findShell, userEnvironment } from '../runtime/shell.ts'

interface Session { pty: IPty; text: string; waiting: string; timer?: NodeJS.Timeout; code?: number }
const sessions = new Map<string, Session>()
const send = (reply: TerminalReply) => process.parentPort.postMessage(reply)

function flush(id: string, session: Session) {
  clearTimeout(session.timer)
  session.timer = undefined
  if (!session.waiting) return
  send({ kind: 'data', id, data: session.waiting })
  session.waiting = ''
}

function open(id: string, folder: string, cols: number, rows: number) {
  const pty = spawn(findShell().file, process.platform === 'win32' ? ['-NoLogo'] : process.platform === 'darwin' ? ['-l'] : [], {
    name: 'xterm-256color', cwd: folder, cols, rows, env: { ...userEnvironment(), COLORTERM: 'truecolor', TERM_PROGRAM: 'Cete' },
  })
  const session: Session = { pty, text: '', waiting: '' }
  sessions.set(id, session)
  pty.onData(data => {
    session.text = (session.text + data).slice(-terminalHistory)
    session.waiting += data
    // A busy program writes thousands of small pieces. One message per frame is enough.
    session.timer ??= setTimeout(() => flush(id, session), 12)
  })
  pty.onExit(({ exitCode }) => {
    flush(id, session)
    session.code = exitCode
    send({ kind: 'exit', id, code: exitCode })
  })
}

process.parentPort.on('message', ({ data: command }: { data: TerminalCommand }) => {
  const session = sessions.get(command.id)
  const running = session && session.code === undefined
  if (command.kind === 'open') {
    try {
      if (!session) open(command.id, command.folder, command.cols, command.rows)
      else if (running) session.pty.resize(command.cols, command.rows)
      if (session) { clearTimeout(session.timer); session.timer = undefined; session.waiting = '' }
      send({ kind: 'opened', id: command.id, text: session?.text ?? '', ...(session?.code !== undefined && { code: session.code }) })
    } catch { send({ kind: 'opened', id: command.id, failed: true }) }
  } else if (command.kind === 'write') { if (running) session.pty.write(command.data) }
  else if (command.kind === 'resize') { if (running) session.pty.resize(command.cols, command.rows) }
  else {
    sessions.delete(command.id)
    if (running) session.pty.kill()
  }
})
