import type { CodaQuoteSource, MemoryRecord } from '@cete/contracts/types.ts'
import { estimateTokens } from '@cete/contracts/token-estimate.ts'
import type { CodaRead } from './reader.ts'

type Quote = { bundle?: string; record: MemoryRecord; content: string; quote: CodaQuoteSource; reviewCue?: string }
type Projection = NonNullable<ReturnType<CodaRead>>

export function codaQuoteLine(content: string, source: CodaQuoteSource) {
  const d = new Date(source.spans[0]!.at)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `[${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}] User: ${content}`
}

/** Fit whole quotes and the instruction for the evidence actually delivered. A reminder chain is indivisible. */
export function assembleCodaQuotes(focus: Projection, slots: number, budget: number, overhead: number) {
  const items: Quote[] = []
  let quoteCost = 0
  let cue = ''
  const add = (records: MemoryRecord[], agenda: boolean) => {
    if (!records.length || items.length + records.length > slots) return
    const batch: Quote[] = []
    let cost = quoteCost
    for (const record of records) {
      const content = focus.presentation.get(record.id)
      const spans = focus.spans(record)
      if (!content || !spans.length || !record.sourceMessageId) return
      if (!agenda && items.some(i => i.content === content)) return
      const quote = { messageId: record.sourceMessageId, version: record.updatedAtMs, spans }
      cost += estimateTokens(codaQuoteLine(content, quote)) + overhead
      batch.push({ record, content, quote, ...(agenda && { bundle: 'agenda' }) })
    }
    const hint = agenda ? focus.hint : focus.check([...items.map(i => i.record), ...records]) || cue
    if (cost + estimateTokens(hint) > budget) return
    items.push(...batch)
    quoteCost = cost
    cue = hint
  }
  for (const record of focus.evidence) add([record], false)
  add(focus.agenda, true)
  if (cue) items.at(-1)!.reviewCue = cue
  return { items, tokens: quoteCost + estimateTokens(cue) }
}
