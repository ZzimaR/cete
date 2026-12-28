import type { MessageRecord, MessageUsage } from '../types.ts'

export interface SessionUsage {
  replies: number
  unreported: number
  input: number
  output: number
  cached: number
  cacheInput: number
  inputReported: boolean
  outputReported: boolean
}

/** Only retained replies belong here. This is not the account-wide billing ledger. */
export function summarizeUsage(messages: readonly MessageRecord[], earlier?: SessionUsage): SessionUsage {
  const totals = earlier ? { ...earlier } : {
    replies: 0, unreported: 0, input: 0, output: 0, cached: 0, cacheInput: 0, inputReported: false, outputReported: false,
  }
  for (const message of messages) {
    if (message.role !== 'bot' || message.status !== 'done') continue
    const usage = message.usage
    totals.replies++
    if (usage?.inputTokens == null || usage.outputTokens == null || usage.incomplete) totals.unreported++
    if (usage?.inputTokens != null) {
      totals.inputReported = true
      totals.input += usage.inputTokens
      if (usage.cacheReadTokens != null && usage.cacheReadTokens <= usage.inputTokens && !usage.incomplete) {
        totals.cached += usage.cacheReadTokens
        totals.cacheInput += usage.inputTokens
      }
    }
    if (usage?.outputTokens != null) {
      totals.outputReported = true
      totals.output += usage.outputTokens
    }
  }
  return totals
}

export function generationRate(usage?: MessageUsage): number | undefined {
  if (usage?.generationMs && usage.generationMs > 0 && usage.generatedTokens && usage.generatedTokens > 0) {
    return usage.generatedTokens * 1000 / usage.generationMs
  }
}
