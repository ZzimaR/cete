import { randomUUID } from 'node:crypto'
import type { ApprovalDecision, PendingApproval } from '@cete/contracts/types.ts'

export type ApprovalOutcome = 'allowed-once' | 'rejected' | 'cancelled' | 'unavailable'

/** The Cete conversation that owns a host agent session. */
export interface ApprovalScope {
  botId: string
  botName: string
  targetId: string
  targetName: string
  sessionId?: string
  taskId?: string
  /** Waiting for a person is not a stall. */
  keepAlive?: () => void
}

export interface ApprovalAsk extends Pick<PendingApproval, 'tool' | 'kind' | 'callId' | 'path' | 'detail' | 'truncated' | 'reason' | 'rememberFor'> {
  hostSessionId?: string
  canRemember?: boolean
}

interface Entry {
  view: PendingApproval
  grant: string
  finish: (outcome: ApprovalOutcome) => void
}

const unknownScope: ApprovalScope = { botId: '', botName: 'Cete', targetId: '', targetName: 'Cete' }

/**
 * Collects tool calls that wait for the user, for every conversation at once.
 * Nothing here grants a permission: each answer applies to one call, except an explicit
 * session grant, which stays in memory and only covers one kind of request: file edits the host
 * already scopes, web access, or the command or kind of command named by `rememberFor`.
 */
export class ApprovalDesk {
  private readonly pending = new Map<string, Entry>()
  private readonly scopes = new Map<string, ApprovalScope>()
  private readonly grants = new Set<string>()
  private readonly declined = new Map<string, Set<string>>()
  private readonly listeners = new Set<(entry: PendingApproval) => void>()
  private lastSeenAt = 0
  private readonly options: { attendedMs?: number; settleMs?: number; tickMs?: number }

  /** `attendedMs` is how long a client may stay silent before a delegated request fails closed. */
  constructor(options: { attendedMs?: number; settleMs?: number; tickMs?: number } = {}) {
    this.options = options
  }

  enter(hostSessionId: string, scope: ApprovalScope): () => void {
    this.scopes.set(hostSessionId, scope)
    return () => {
      this.scopes.delete(hostSessionId)
      this.declined.delete(hostSessionId)
    }
  }

  onPending(listener: (entry: PendingApproval) => void): () => void {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  /** A client that polls can show the request. */
  markSeen() { this.lastSeenAt = Date.now() }

  list(): PendingApproval[] {
    return [...this.pending.values()].map(entry => entry.view)
  }

  wasDeclined(hostSessionId: string, callId: string): boolean {
    return this.declined.get(hostSessionId)?.has(callId) ?? false
  }

  decide(id: string, decision: ApprovalDecision): boolean {
    const entry = this.pending.get(id)
    if (!entry) return false
    if (decision === 'allow-session') {
      if (!entry.view.canRemember) return false
      const { grant } = entry
      this.grants.add(grant)
      // Settle parallel requests that the new grant already covers.
      for (const other of [...this.pending.values()]) {
        if (other.view.canRemember && other.grant === grant) other.finish('allowed-once')
      }
      return true
    }
    entry.finish(decision === 'allow' ? 'allowed-once' : 'rejected')
    return true
  }

  /**
   * Ask the user. With `delegate`, the host's own answerers run at the same time and the first
   * real answer wins. Without anyone to answer, the request fails closed as it did before.
   */
  async request(ask: ApprovalAsk, signal?: AbortSignal, delegate?: () => Promise<ApprovalOutcome>): Promise<ApprovalOutcome> {
    if (signal?.aborted) return 'cancelled'
    const scope = (ask.hostSessionId !== undefined && this.scopes.get(ask.hostSessionId)) || unknownScope
    const canRemember = Boolean(ask.canRemember && scope.botId)
    const grant = grantKey(scope, ask)
    if (canRemember && this.grants.has(grant)) return 'allowed-once'

    let hostUnavailable = false
    const host = delegate && Promise.resolve().then(delegate).catch((): ApprovalOutcome => 'unavailable')
    if (host) {
      // Automatic reviewers usually answer at once. Do not flash a card for them.
      const early = await Promise.race([host, new Promise<undefined>(resolve => setTimeout(resolve, this.options.settleMs ?? 500))])
      if (signal?.aborted) return 'cancelled'
      if (early !== undefined && early !== 'unavailable') return this.record(ask, early)
      hostUnavailable = early === 'unavailable'
      if (hostUnavailable && !this.attended()) return 'unavailable'
    }

    const outcome = await new Promise<ApprovalOutcome>(resolve => {
      const id = randomUUID()
      const finish = (value: ApprovalOutcome) => {
        if (!this.pending.delete(id)) return
        clearInterval(timer)
        signal?.removeEventListener('abort', cancel)
        resolve(value)
      }
      const cancel = () => finish('cancelled')
      const { hostSessionId: _session, canRemember: _remember, ...details } = ask
      const { keepAlive, ...owner } = scope
      const view: PendingApproval = { ...details, ...owner, id, canRemember, createdAtMs: Date.now() }
      const timer = setInterval(() => {
        keepAlive?.()
        if (hostUnavailable && !this.attended()) finish('unavailable')
      }, this.options.tickMs ?? 5000)
      timer.unref?.()
      this.pending.set(id, { view, grant, finish })
      signal?.addEventListener('abort', cancel, { once: true })
      void host?.then(value => {
        if (value === 'unavailable') hostUnavailable = true
        else finish(value)
      })
      for (const listener of this.listeners) listener(view)
    })
    return this.record(ask, outcome)
  }

  dispose() {
    for (const entry of [...this.pending.values()]) entry.finish('cancelled')
    this.listeners.clear()
  }

  private attended() {
    return Date.now() - this.lastSeenAt <= (this.options.attendedMs ?? 90_000)
  }

  private record(ask: ApprovalAsk, outcome: ApprovalOutcome) {
    if (outcome === 'rejected' && ask.hostSessionId !== undefined && ask.callId) {
      const calls = this.declined.get(ask.hostSessionId) ?? new Set()
      calls.add(ask.callId)
      this.declined.set(ask.hostSessionId, calls)
    }
    return outcome
  }
}

function grantKey(scope: ApprovalScope, { kind, rememberFor, tool, path }: ApprovalAsk) {
  const subject = rememberFor !== undefined ? JSON.stringify(['command', tool, path, rememberFor]) : kind === 'web' ? kind : 'files'
  return [scope.targetId, scope.sessionId ?? '', scope.botId, subject].join('\0')
}
