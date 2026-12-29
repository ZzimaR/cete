import { setTimeout as delay } from 'node:timers/promises'
import type { BotRecord } from '@cete/contracts/types.ts'
import { tryClaimExecution } from '../persistence.ts'

// Native agents share an OS-backed lock scoped by (bot, conversation/session) so
// distinct sessions and rooms can run in parallel while same-session work stays ordered.
// A whole-bot lock (no scopeKey) still blocks all scoped slots for that bot.
export class AgentScheduler {
  private readonly held = new Map<string, () => void>()
  private readonly waiters = new Map<string, Set<symbol>>()

  private readonly directory: string
  private readonly onFree: (id: string) => void

  constructor(directory: string, onFree: (id: string) => void) {
    this.directory = directory
    this.onFree = onFree
  }

  private slotKey(botId: string, scopeKey?: string) {
    return scopeKey ? `${botId}::${scopeKey}` : botId
  }

  tryAcquire(bot: BotRecord, scopeKey?: string, ticket?: symbol): (() => void) | undefined {
    if (bot.mode !== 'agent' || bot.modelConfig.source === 'custom') return () => {}
    return this.tryExclusive(bot, scopeKey, ticket)
  }

  // Reviews are serialized per reviewer within their scope; ordinary Chat stays concurrent.
  tryExclusive(bot: BotRecord, scopeKey?: string, ticket?: symbol): (() => void) | undefined {
    const key = this.slotKey(bot.id, scopeKey)
    if (this.held.has(key)) return
    if (scopeKey && this.held.has(bot.id)) return
    const queue = this.waiters.get(key)
    if (queue?.size && queue.values().next().value !== ticket) return
    if (scopeKey) {
      // Respect any cross-host whole-bot lock before taking a scoped slot.
      const wholeProbe = tryClaimExecution(this.directory, 'agent', bot.id)
      if (!wholeProbe) return
      wholeProbe()
    }
    const release = tryClaimExecution(this.directory, 'agent', key)
    if (!release) return
    this.held.set(key, release)
    return () => {
      if (this.held.get(key) !== release) return
      this.held.delete(key)
      release()
      queueMicrotask(() => this.onFree(bot.id))
    }
  }

  async acquire(bot: BotRecord, signal: AbortSignal, waiting: () => void, scopeKey?: string): Promise<() => void> {
    signal.throwIfAborted()
    const immediate = this.tryAcquire(bot, scopeKey)
    if (immediate) return immediate
    const key = this.slotKey(bot.id, scopeKey)
    const queue = this.waiters.get(key) ?? new Set<symbol>()
    const ticket = Symbol()
    this.waiters.set(key, queue)
    queue.add(ticket)
    try {
      waiting()
      while (true) {
        await delay(250, undefined, { signal })
        const release = this.tryAcquire(bot, scopeKey, ticket)
        if (release) return release
      }
    } finally {
      queue.delete(ticket)
      if (!queue.size) this.waiters.delete(key)
      if (signal.aborted && !this.held.has(key)) this.onFree(bot.id)
    }
  }

  dispose() {
    for (const release of this.held.values()) release()
    this.held.clear()
  }
}
