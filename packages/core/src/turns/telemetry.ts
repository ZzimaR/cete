import type { MessageUsage } from '@cete/contracts/types.ts'

export interface ProviderUsage {
  /** Input that was neither read from nor written to a cache. */
  inputTokens?: number
  outputTokens?: number
  cacheReadTokens?: number
  cacheWriteTokens?: number
}

interface OpenAIUsage {
  prompt_tokens?: number
  completion_tokens?: number
  prompt_cache_hit_tokens?: number
  prompt_tokens_details?: { cached_tokens?: number }
}

function count(n: number | undefined) {
  return n !== undefined && Number.isSafeInteger(n) && n >= 0 ? n : undefined
}

export function providerUsage(raw: OpenAIUsage): ProviderUsage {
  const prompt = count(raw.prompt_tokens)
  const cached = count(raw.prompt_tokens_details?.cached_tokens ?? raw.prompt_cache_hit_tokens)
  const hit = prompt !== undefined && cached !== undefined && cached <= prompt ? cached : undefined
  return {
    inputTokens: prompt === undefined ? undefined : prompt - (hit ?? 0),
    outputTokens: count(raw.completion_tokens),
    ...(hit !== undefined ? { cacheReadTokens: hit } : {}),
  }
}

/** One accumulator per reply. Never time a scheduler, tool execution or first-token wait. */
export class ReplyTelemetry {
  private first?: number
  private last?: number
  private calls = 0
  private readonly total: MessageUsage = {}

  start() {
    this.first = undefined
    this.last = undefined
  }

  delta(now = performance.now()) {
    this.first ??= now
    this.last = now
  }

  finish(raw?: ProviderUsage, toolCall = false) {
    const read = count(raw?.cacheReadTokens)
    const write = count(raw?.cacheWriteTokens)
    const fresh = count(raw?.inputTokens)
    const output = count(raw?.outputTokens)
    const total = this.total
    const input = fresh === undefined ? undefined : fresh + (read ?? 0) + (write ?? 0)
    if (input === undefined || output === undefined) total.incomplete = true
    if (input !== undefined) total.inputTokens = (total.inputTokens ?? 0) + input
    if (output !== undefined) total.outputTokens = (total.outputTokens ?? 0) + output
    if (input !== undefined) total.contextTokens = input
    else delete total.contextTokens
    // A missing counter is not a reported zero. Don't publish a partial hit ratio.
    if (read !== undefined && (!this.calls || total.cacheReadTokens !== undefined)) {
      total.cacheReadTokens = (total.cacheReadTokens ?? 0) + read
    } else delete total.cacheReadTokens
    if (write !== undefined && (!this.calls || total.cacheWriteTokens !== undefined)) {
      total.cacheWriteTokens = (total.cacheWriteTokens ?? 0) + write
    } else delete total.cacheWriteTokens

    const elapsed = this.last !== undefined && this.first !== undefined ? Math.round(this.last - this.first) : 0
    // Some adapters buffer the entire result or only emit a single tool block.
    if (!toolCall && output && elapsed >= 100) {
      total.generationMs = (total.generationMs ?? 0) + elapsed
      total.generatedTokens = (total.generatedTokens ?? 0) + output
    }
    this.calls++
    this.start()
  }

  result(contextWindow?: number): MessageUsage | undefined {
    const total = this.total
    if (total.inputTokens === undefined && total.outputTokens === undefined) return
    return { ...total, ...(count(contextWindow) ? { contextWindow } : {}) }
  }
}
