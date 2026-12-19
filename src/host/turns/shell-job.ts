import type { Context } from '@deepseek-ai/cordis'
import { safeGetService } from '../services.ts'
import type { JobId, JobRegistry, JobSettledData, JobView } from '@deepseek-ai/dsh-jobs'
import type { SessionId } from '@deepseek-ai/dsh-session'
import type { DeliveryAudit, PendingCommand } from '../tasks/delivery-audit.ts'

// The session identifies the creating tool call. Only the host registry supplies
// the numeric exit code. Neither job_output nor the assistant's reply is evidence.
export class ShellJobTracker {
  private readonly receipts = new Map<string, JobSettledData>()
  private readonly pending = new Map<string, { command: PendingCommand; callId: string; kind: string }>()

  private readonly registry: Pick<JobRegistry, 'get' | 'wait'>
  private readonly owner: SessionId
  private readonly commands: readonly string[]

  constructor(registry: Pick<JobRegistry, 'get' | 'wait'>, owner: SessionId, commands: readonly string[]) {
    this.registry = registry
    this.owner = owner
    this.commands = commands
  }

  track(command: PendingCommand, callId: string, kind: string) {
    this.pending.set(command.command, { command, callId, kind })
  }

  // A fast job may settle before the originating tool returns its handle.
  settled(data: JobSettledData) {
    if (data.owner === this.owner && this.commands.includes(data.label)) this.receipts.set(data.jobId, data)
  }

  async finish(signal: AbortSignal) {
    for (const { command, callId, kind } of this.pending.values()) {
      await this.verify(command, callId, kind, signal)
    }
  }

  private async verify(command: PendingCommand, callId: string, kind: string, signal: AbortSignal) {
    const id = command.jobId as JobId
    const matches = (view: JobView) => view.id === id && view.owner === this.owner &&
      view.label === command.command && view.kind === kind
    try {
      signal.throwIfAborted()
      let view = this.registry.get(id, this.owner)
      if (!matches(view)) return
      if (view.status === 'running') {
        // Keep the session alive until settlement, bounded by the turn watchdog.
        view = await this.registry.wait(id, 2_147_483_647, this.owner, signal)
      }
      signal.throwIfAborted()
      const receipt = this.receipts.get(id)
      // Older hosts can lack structured exit codes. Do not parse a status line.
      const { exitCode } = view as JobView & { exitCode?: number }
      if (!matches(view) || view.status !== 'completed' || exitCode == null || !Number.isInteger(exitCode) ||
        !receipt || receipt.label !== command.command || !callId || receipt.toolCall?.callId !== callId || receipt.kind !== kind ||
        receipt.cause !== 'producer' || !receipt.producerReported || receipt.status !== 'completed' ||
        receipt.startedAt !== view.startedAt || receipt.finishedAt !== view.finishedAt) return
      // The shell appends sandbox warnings to detail. Veto them even on exit 0.
      if (view.detail !== 'exit code: ' + exitCode || receipt.detail !== view.detail) return
      command.settle(exitCode)
    } catch {
      // Eviction, unsupported hosts and inaccessible jobs leave the audit blocked.
      signal.throwIfAborted()
    }
  }
}

export function trackShellChecks(agentCtx: Context, sessionId: SessionId, audit: DeliveryAudit) {
  const registry = safeGetService<JobRegistry>(agentCtx, 'jobs')
  const jobs = registry ? new ShellJobTracker(registry, sessionId, audit.commands) : undefined
  agentCtx.on('tools/execute', async (exec, next) => {
    const record = await audit.observe(exec.name, exec.arguments)
    exec.signal.throwIfAborted()
    const result = await next()
    const pending = record?.(result)
    if (pending) jobs?.track(pending, exec.callId, exec.name)
    return result
  })
  return jobs
}
