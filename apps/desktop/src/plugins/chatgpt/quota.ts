import childProcess from 'node:child_process'
import { isAbsolute, join } from 'node:path'
import type { QuotaWindow } from '@cete/contracts/desktop.ts'
import manifest from '../../../package.json' with { type: 'json' }
import { withSignedCli } from '../local-cli.ts'
import { plans } from '../../../official/plans/index.ts'
import type { QuotaProvider } from '../quota.ts'

type RecordValue = Record<string, unknown>
function record(value: unknown): value is RecordValue {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

/** The caller verifies the executable. Codex owns its own login and credentials. */
export async function codexUsage(executable: string): Promise<QuotaWindow[] | undefined> {
  if (!isAbsolute(executable)) return
  const env: NodeJS.ProcessEnv = {}
  for (const key of ['SystemRoot', 'WINDIR', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'HOME', 'TEMP', 'TMP', 'TMPDIR']) {
    if (process.env[key]) env[key] = process.env[key]
  }
  const cwd = process.platform === 'win32' ? join(env.SystemRoot ?? '', 'System32') : '/'
  if (!isAbsolute(cwd)) return
  try {
    const child = childProcess.spawn(executable, ['app-server', '--listen', 'stdio://'], {
      cwd, env, shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'],
    })
    return await new Promise<QuotaWindow[] | undefined>(resolve => {
      let done = false
      const finish = (rows?: QuotaWindow[]) => {
        if (done) return
        done = true
        clearTimeout(timer)
        resolve(rows)
        child.stdin.destroy()
        child.stdout.destroy()
        child.kill('SIGKILL')
      }
      const stop = () => finish()
      const timer = setTimeout(stop, 8000)
      child.on('error', stop).on('close', stop)
      child.stdin.on('error', stop)
      child.stdout.on('error', stop).on('end', stop)
      const send = (frame: object) => child.stdin.write(JSON.stringify(frame) + '\n')
      let expected = 1, bytes = 0, buffer = ''
      child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
        if (done || (bytes += Buffer.byteLength(chunk)) > 256 * 1024) return stop()
        buffer += chunk
        try {
          for (let end; (end = buffer.indexOf('\n')) >= 0;) {
            const line = buffer.slice(0, end).trim()
            buffer = buffer.slice(end + 1)
            if (!line) continue
            const frame: unknown = JSON.parse(line)
            if (!record(frame)) return stop()
            if (typeof frame.method === 'string' && frame.id === undefined) continue
            if (frame.method !== undefined || frame.id !== expected || frame.error || !record(frame.result)) return stop()
            if (expected === 2) return finish(plans.chatgpt.quota(frame.result))
            expected = 2
            send({ method: 'initialized' })
            send({ method: 'account/rateLimits/read', id: expected })
          }
        } catch { stop() }
      })
      send({ method: 'initialize', id: expected, params: { clientInfo: { name: 'cete', title: 'Cete', version: manifest.version } } })
    })
  } catch { return undefined }
}

/** QuotaProvider implementation for ChatGPT (read from the signed local Codex client). */
export const chatgptQuotaProvider: QuotaProvider = {
  source: plans.chatgpt.quotaSource,
  async read() {
    if (process.platform !== 'win32') return
    const result = await withSignedCli('codex', ({ file }) => codexUsage(file))
    return result.status === 'ok' ? result.value : undefined
  },
}
