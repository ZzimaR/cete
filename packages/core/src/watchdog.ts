import { CeteError } from './errors.ts'

export function combineSignals(parent: AbortSignal | undefined, timeoutMs: number): { controller: AbortController; cleanup: () => void } {
  const controller = new AbortController()
  const onParentAbort = (): void => {
    controller.abort(parent?.reason ?? new CeteError('Operation cancelled.', 'CETE_ABORTED'))
  }
  if (parent) {
    if (parent.aborted) {
      onParentAbort()
    } else {
      parent.addEventListener('abort', onParentAbort, { once: true })
    }
  }
  const timer = setTimeout(() => {
    controller.abort(new CeteError(`Bot turn timed out after ${Math.round(timeoutMs / 1000)}s.`, 'CETE_ABORTED'))
  }, timeoutMs)

  return {
    controller,
    cleanup: () => {
      clearTimeout(timer)
      if (parent) parent.removeEventListener('abort', onParentAbort)
    },
  }
}

interface ActivityWatchdog {
  controller: AbortController
  /** Restart the inactivity timer. A planned wait does not count as inactivity. */
  touch: (plannedWaitMs?: number) => void
  timedOut: () => boolean
  cleanup: () => void
}

/**
 * Activity-based watchdog signal: resets the stall timer whenever streaming text,
 * reasoning, or tool activity occurs, so active long-running work is not killed
 * by a fixed short wall-clock timer. Still enforces an inactivity stall timeout
 * and an optional generous safety ceiling.
 */
export function combineSignalsWithWatchdog(
  parent: AbortSignal | undefined,
  inactivityTimeoutMs: number,
  maxWallClockMs?: number,
): ActivityWatchdog {
  const controller = new AbortController()
  let abortReason: 'stall' | 'ceiling' | 'parent' | null = null
  let disposed = false

  const onParentAbort = (): void => {
    if (abortReason === null) abortReason = 'parent'
    controller.abort(parent?.reason ?? new CeteError('Operation cancelled.', 'CETE_ABORTED'))
  }
  if (parent) {
    if (parent.aborted) {
      onParentAbort()
    } else {
      parent.addEventListener('abort', onParentAbort, { once: true })
    }
  }

  let stallTimer: ReturnType<typeof setTimeout> | null = null
  const scheduleStall = (plannedWaitMs = 0): void => {
    if (disposed || controller.signal.aborted) return
    if (stallTimer) clearTimeout(stallTimer)
    stallTimer = setTimeout(() => {
      if (abortReason === null) abortReason = 'stall'
      controller.abort(
        new CeteError(`Bot turn stalled without progress for ${Math.round(inactivityTimeoutMs / 1000)}s.`, 'CETE_ABORTED'),
      )
    }, inactivityTimeoutMs + plannedWaitMs)
  }

  let ceilingTimer: ReturnType<typeof setTimeout> | null = null
  if (typeof maxWallClockMs === 'number' && maxWallClockMs > 0) {
    ceilingTimer = setTimeout(() => {
      if (abortReason === null) abortReason = 'ceiling'
      controller.abort(
        new CeteError(`Bot turn exceeded safety ceiling (${Math.round(maxWallClockMs / 60_000)}m).`, 'CETE_ABORTED'),
      )
    }, maxWallClockMs)
  }

  scheduleStall()

  return {
    controller,
    touch: scheduleStall,
    timedOut: () => abortReason === 'stall' || abortReason === 'ceiling',
    cleanup: () => {
      disposed = true
      if (stallTimer) clearTimeout(stallTimer)
      if (ceilingTimer) clearTimeout(ceilingTimer)
      if (parent) parent.removeEventListener('abort', onParentAbort)
    },
  }
}
