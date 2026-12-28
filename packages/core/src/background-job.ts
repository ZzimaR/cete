import type { BotRecord } from '@cete/contracts/types.ts'
import type { AskOptions, AskResult } from './collaboration/conversation.ts'
import { CeteError, errorMessage, isAbortError } from './errors.ts'
import type { BackgroundJobs } from './services.ts'
import type { JobId, SessionId } from './turns/protocol.ts'

/**
 * Launch an asynchronous Bot/Room turn tracked by DSH's native `ctx.jobs` registry
 * so completion automatically wakes/notifies the owning agent session.
 * Returns `null` if no job controller (`tool-jobs`) is attached.
 */
export function startBackgroundJob(
  jobs: BackgroundJobs, target: BotRecord,
  run: (options: AskOptions) => Promise<AskResult>, cancelRun: (runId: string) => void,
  options: AskOptions & { owner?: SessionId; callId?: string; rootCallId?: string },
): { jobId: JobId; target: BotRecord } | null {
  const label = `${target.name}: ${String(options.text || '').replace(/\s+/g, ' ').slice(0, 60)}`

  try {
    const jobId = jobs.start({
      kind: 'cete',
      label,
      ...(options.owner ? { owner: options.owner } : {}),
      run: (jobHandle) => {
        const ctrl = new AbortController()
        let activeRunId = ''
        const done = (async () => {
          try {
            jobHandle.updateProgress(`Waiting for ${target.name}…`)
            const result = await run({
              ...options,
              signal: ctrl.signal,
              onEvent: (ev) => {
                if (ev.type === 'run-start') activeRunId = ev.runId
                if (ev.type === 'bot-start') {
                  jobHandle.updateProgress(`${ev.botName} (${ev.mode}) thinking…`)
                } else if (ev.type === 'bot-done') {
                  const header = target.kind === 'room' ? `[${ev.message.senderName}] ` : ''
                  jobHandle.append(`${header}${ev.message.text}\n`, { channel: 'stdout' })
                } else if (ev.type === 'bot-error') {
                  jobHandle.append(`[error] ${ev.error}\n`, { channel: 'stderr' })
                }
              },
            })
            const doneReplies = result.replies.filter(r => r.status === 'done')
            if (result.replies.length > 0 && doneReplies.length === 0) {
              const detail = result.replies.map(r => r.error).filter(Boolean).join('; ') || 'All speakers failed.'
              return { status: 'failed' as const, detail }
            }
            const summaryText = doneReplies
              .map(r => (target.kind === 'room' ? `[${r.senderName}]: ${r.text}` : r.text))
              .join('\n\n')
            return {
              status: 'completed' as const,
              result: summaryText || '(no reply)',
            }
          } catch (err) {
            if (ctrl.signal.aborted || isAbortError(err)) {
              return { status: 'killed' as const, detail: errorMessage(err) }
            }
            return { status: 'failed' as const, detail: errorMessage(err) }
          }
        })()

        return {
          cancel: (reason?: string) => {
            ctrl.abort(new CeteError(reason || 'Job cancelled.', 'CETE_ABORTED'))
            if (activeRunId) cancelRun(activeRunId)
          },
          done,
        }
      },
    })
    return { jobId, target }
  } catch (err) {
    // If no job controller is attached (JOB_CONTROLLER_UNAVAILABLE), let caller fall back cleanly
    if (err && typeof err === 'object' && (err as { code?: string }).code === 'JOB_CONTROLLER_UNAVAILABLE') {
      return null
    }
    throw err
  }
}
