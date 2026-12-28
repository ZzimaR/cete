import { setTimeout as sleep } from 'node:timers/promises'
import type { RetryNotice } from '@cete/contracts/types.ts'

const MAX_RETRIES = 5
/** Total time one request may spend waiting, including cooldowns the provider asks for. */
const MAX_WAIT_MS = 60_000

// A bad certificate, a rejected redirect or an invalid address never recovers by itself.
const transientNetwork = new Set([
  'ECONNRESET', 'ECONNREFUSED', 'ECONNABORTED', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN',
  'ENETDOWN', 'ENETUNREACH', 'EHOSTUNREACH', 'EPIPE',
  'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT', 'UND_ERR_SOCKET',
])
const cooldowns = new WeakMap<object, number>()

function networkFailure(error: unknown) {
  if (!(error instanceof Error) || error.name === 'AbortError') return false
  const cause = (error.cause ?? error) as { code?: string }
  return transientNetwork.has(cause.code ?? '') ||
    (error instanceof TypeError && !error.cause && /fetch failed|network|offline|terminated/i.test(error.message))
}

function retryAfter(response?: Response) {
  const hint = response?.headers.get('retry-after')?.trim()
  if (!hint) return 0
  if (/^\d+$/.test(hint)) return Number(hint) * 1000
  return Math.max(0, Date.parse(hint) - Date.now()) || 0
}

export function temporaryStatus(status: number) {
  return status === 408 || status === 409 || status === 429 || status >= 500
}

/** Mark an error that is worth another try, keeping any cooldown the provider asked for. */
export function temporary<E extends Error>(error: E, response?: Response): E {
  cooldowns.set(error, retryAfter(response))
  return error
}

/** Overload and server faults can also arrive as an event after the stream has started. */
export function temporaryFault(fault: unknown) {
  const { type, code } = (fault ?? {}) as { type?: unknown; code?: unknown }
  return temporaryStatus(Number(code)) ||
    /overloaded|rate_limit|server_error|api_error|timeout|unavailable/i.test(`${String(type)} ${String(code)}`)
}

/**
 * Decides how one model request is retried. The wait doubles from about 1 to 16 seconds.
 * The caller must repeat the whole request and drop what the failed attempt produced.
 */
export function requestRetries(signal?: AbortSignal) {
  let attempt = 0
  let waited = 0
  return {
    /** The next retry, or undefined when the error is permanent or the budget is spent. */
    next(error: unknown): RetryNotice | undefined {
      if (signal?.aborted || attempt >= MAX_RETRIES || !(error instanceof Error)) return
      if (!cooldowns.has(error) && !networkFailure(error)) return
      const delayMs = Math.max(cooldowns.get(error) ?? 0, Math.round(1000 * 2 ** attempt * (1 + Math.random() * 0.25)))
      // Never shorten the provider's cooldown to fit our budget.
      if (waited + delayMs > MAX_WAIT_MS) return
      waited += delayMs
      return { attempt: ++attempt, maxAttempts: MAX_RETRIES, delayMs }
    },
    wait: (notice: RetryNotice) => sleep(notice.delayMs, undefined, { signal }),
  }
}

/** Repeat a model stream after a temporary failure, even when it broke halfway through. */
export async function* retryStream<T>(open: () => AsyncIterable<T>, signal?: AbortSignal): AsyncGenerator<T | { type: 'retry'; notice: RetryNotice }> {
  const retries = requestRetries(signal)
  while (true) {
    signal?.throwIfAborted()
    let notice: RetryNotice | undefined
    try {
      yield* open()
      return
    } catch (error) {
      signal?.throwIfAborted()
      notice = retries.next(error)
      if (!notice) throw error
    }
    yield { type: 'retry', notice }
    await retries.wait(notice)
  }
}
