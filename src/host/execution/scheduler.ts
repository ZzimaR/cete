import { setTimeout as delay } from 'node:timers/promises'
import type { BotRecord } from '../../shared/types.ts'
import { tryClaimExecution } from '../persistence.ts'

// Native agents share an OS-backed lock across foreground turns, private DMs and tasks.
// The OS releases it on process exit, even if the host misses a heartbeat.
export class AgentScheduler {
  private readonly held = new Map<string, () => void>()
  private readonly waiters = new Map<string, Set<symbol>>()

  constructor(private readonly directory: string, private readonly onFree: (id: string) => void) {}

  tryAcquire(bot: BotRecord, ticket?: symbol): (() => void) | undefined {
    if (bot.mode !== 'agent' || bot.modelConfig.source === 'custom') return () => {}
    return this.tryExclusive(bot, ticket)
  }

  // Reviews are serialized per reviewer, including Chat models. Ordinary Chat stays concurrent.
  tryExclusive(bot: BotRecord, ticket?: symbol): (() => void) | undefined {
    if (this.held.has(bot.id)) return
    const queue = this.waiters.get(bot.id)
    if (queue?.size && queue.values().next().value !== ticket) return
    const release = tryClaimExecution(this.directory, 'agent', bot.id)
    if (!release) return
    this.held.set(bot.id, release)
    return () => {
      if (this.held.get(bot.id) !== release) return
      this.held.delete(bot.id)
      release()
      queueMicrotask(() => this.onFree(bot.id))
    }
  }

  async acquire(bot: BotRecord, signal: AbortSignal, waiting: () => void): Promise<() => void> {
    signal.throwIfAborted()
    const immediate = this.tryAcquire(bot)
    if (immediate) return immediate
    const queue = this.waiters.get(bot.id) ?? new Set<symbol>()
    const ticket = Symbol()
    this.waiters.set(bot.id, queue)
    queue.add(ticket)
    try {
      waiting()
      while (true) {
        await delay(250, undefined, { signal })
        const release = this.tryAcquire(bot, ticket)
        if (release) return release
      }
    } finally {
      queue.delete(ticket)
      if (!queue.size) this.waiters.delete(bot.id)
      if (signal.aborted && !this.held.has(bot.id)) this.onFree(bot.id)
    }
  }

  dispose() {
    for (const release of this.held.values()) release()
    this.held.clear()
  }
}
