import { setTimeout as delay } from 'node:timers/promises'
import { resolve } from 'node:path'
import { tryClaimExecution } from '../persistence.ts'
import { physicalPath } from '../workspace-paths.ts'

const DEFAULT_TIMEOUT_MS = 30_000
const MIN_POLL_MS = 35
const MAX_POLL_MS = 140

export type DirectoryLockMode = 'shared' | 'exclusive'

interface Waiter {
  mode: DirectoryLockMode
  wake: () => void
}

interface DirLockState {
  readers: number
  writer: boolean
  queue: Waiter[]
}

const states = new Map<string, DirLockState>()

/** Normalize a workspace directory path into a stable cross-platform lock identity. */
export function canonicalDirectoryLockKey(rawDir: string): string {
  const resolved = physicalPath(rawDir) ?? resolve(rawDir)
  const trimmed = resolved.length > 1 ? resolved.replace(/[\\/]+$/, '') : resolved
  return process.platform === 'win32' ? trimmed.toLowerCase() : trimmed
}

function getState(key: string): DirLockState {
  let state = states.get(key)
  if (!state) {
    state = { readers: 0, writer: false, queue: [] }
    states.set(key, state)
  }
  return state
}

function canGrant(state: DirLockState, mode: DirectoryLockMode): boolean {
  if (mode === 'exclusive') return !state.writer && state.readers === 0
  return !state.writer
}

function drainQueue(key: string) {
  const state = states.get(key)
  if (!state) return
  while (state.queue.length > 0) {
    const head = state.queue[0]!
    if (!canGrant(state, head.mode)) break
    state.queue.shift()
    if (head.mode === 'exclusive') {
      state.writer = true
      queueMicrotask(head.wake)
      break
    }
    state.readers += 1
    queueMicrotask(head.wake)
  }
  if (!state.writer && state.readers === 0 && state.queue.length === 0) {
    states.delete(key)
  }
}

function busyError() {
  return Object.assign(
    new Error('FS_DIR_BUSY: 同一工作目录正在被其他会话写入，请稍后重试。'),
    { code: 'FS_DIR_BUSY' },
  )
}

/**
 * Acquire a workspace directory write lock.
 *
 * - `'shared'` (used by per-file mutations that already hold an exclusive per-file lock):
 *   multiple distinct files in the same directory may be written concurrently, while
 *   blocking against directory-wide `'exclusive'` shell operations.
 * - `'exclusive'` (used by shell tools `bash`/`pwsh` that can mutate arbitrary files):
 *   waits for active writers in the same directory and serializes across hosts via SQLite.
 *
 * Distinct directories never contend.
 */
export async function acquireDirectoryWriteLock(
  locksRoot: string,
  rawDir: string,
  signal?: AbortSignal,
  options?: { timeoutMs?: number; mode?: DirectoryLockMode },
): Promise<() => void> {
  signal?.throwIfAborted()
  const mode: DirectoryLockMode = options?.mode ?? 'exclusive'
  const key = canonicalDirectoryLockKey(rawDir)
  const timeoutMs = Math.max(100, options?.timeoutMs ?? DEFAULT_TIMEOUT_MS)
  const deadline = Date.now() + timeoutMs
  const state = getState(key)

  // Fair writer-preferring queue: only fast-grant if queue is empty and compatible.
  if (state.queue.length === 0 && canGrant(state, mode)) {
    if (mode === 'exclusive') state.writer = true
    else state.readers += 1
  } else {
    await new Promise<void>((resolveWait, rejectWait) => {
      const remaining = deadline - Date.now()
      if (remaining <= 0) {
        rejectWait(busyError())
        return
      }
      const waiter: Waiter = {
        mode,
        wake() {
          cleanup()
          resolveWait()
        },
      }
      const removeWaiter = () => {
        const idx = state.queue.indexOf(waiter)
        if (idx >= 0) state.queue.splice(idx, 1)
        drainQueue(key)
      }
      const onAbort = () => {
        cleanup()
        removeWaiter()
        rejectWait(signal?.reason ?? Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' }))
      }
      const timer = setTimeout(() => {
        cleanup()
        removeWaiter()
        rejectWait(busyError())
      }, remaining)
      timer.unref?.()
      const cleanup = () => {
        clearTimeout(timer)
        signal?.removeEventListener('abort', onAbort)
      }
      signal?.addEventListener('abort', onAbort, { once: true })
      state.queue.push(waiter)
    })
  }

  let released = false
  let osRelease: (() => void) | undefined
  const releaseInProcess = () => {
    const s = states.get(key)
    if (!s) return
    if (mode === 'exclusive') s.writer = false
    else s.readers = Math.max(0, s.readers - 1)
    drainQueue(key)
  }

  try {
    let pollMs = MIN_POLL_MS
    while (true) {
      signal?.throwIfAborted()
      const claimed = tryClaimExecution(locksRoot, 'workspace', key)
      if (claimed) {
        if (mode === 'exclusive') {
          osRelease = claimed
        } else {
          // Probe succeeded: no cross-host exclusive shell command holds this directory.
          claimed()
        }
        break
      }
      const remaining = deadline - Date.now()
      if (remaining <= 0) throw busyError()
      await delay(Math.min(pollMs, remaining), undefined, { signal })
      pollMs = Math.min(MAX_POLL_MS, Math.round(pollMs * 1.4))
    }
  } catch (error) {
    releaseInProcess()
    throw error
  }

  return () => {
    if (released) return
    released = true
    try {
      osRelease?.()
    } finally {
      releaseInProcess()
    }
  }
}
