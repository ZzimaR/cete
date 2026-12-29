import { randomUUID } from 'node:crypto'
import type { ApprovalDecision, PendingApproval } from '@cete/contracts/types.ts'

export type ApprovalOutcome = 'allowed-once' | 'rejected' | 'cancelled'

/** The conversation that owns an agent session. */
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
 * session grant, which stays in memory and only covers one kind of request: file edits inside
 * the allowed folders, web access, or the command or kind of command named by `rememberFor`.
 */
export class ApprovalDesk {
  private readonly pending = new Map<string, Entry>()
  private readonly scopes = new Map<string, ApprovalScope>()
  private readonly grants = new Set<string>()
  private readonly declined = new Map<string, Set<string>>()
  private readonly listeners = new Set<(entry: PendingApproval) => void>()
  private readonly options: { tickMs?: number }

  constructor(options: { tickMs?: number } = {}) {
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

  async request(ask: ApprovalAsk, signal?: AbortSignal): Promise<ApprovalOutcome> {
    if (signal?.aborted) return 'cancelled'
    const scope = (ask.hostSessionId !== undefined && this.scopes.get(ask.hostSessionId)) || unknownScope
    const canRemember = Boolean(ask.canRemember && scope.botId)
    const grant = grantKey(scope, ask)
    if (canRemember && this.grants.has(grant)) return 'allowed-once'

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
      }, this.options.tickMs ?? 5000)
      timer.unref?.()
      this.pending.set(id, { view, grant, finish })
      signal?.addEventListener('abort', cancel, { once: true })
      for (const listener of this.listeners) listener(view)
    })
    return this.record(ask, outcome)
  }

  dispose() {
    for (const entry of [...this.pending.values()]) entry.finish('cancelled')
    this.listeners.clear()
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
