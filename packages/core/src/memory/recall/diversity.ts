import type { MemoryRecord } from '@cete/contracts/types.ts'
import { fuseRanks } from './hybrid.ts'

// Equality is deliberately stricter than similarity: case, punctuation,
// numbers and the complete exception list are significant.
export function duplicateKey(m: Pick<MemoryRecord, 'content' | 'scope' | 'scopeId' | 'lessonKind' | 'sourceConversationId' | 'sourceMessageId' | 'type'> & {
  dmOnly?: boolean | number
}, content = m.content) {
  // A decision can return to an earlier value. Its source turn distinguishes
  // that event from a second copy of the same turn.
  const turn = m.type === 'decision' && m.scopeId != null && m.sourceConversationId === m.scopeId ? m.sourceMessageId : null
  return JSON.stringify([m.scope, m.scopeId, !!m.dmOnly, m.scope === 'bot' && m.lessonKind ? m.sourceConversationId : null, turn, content])
}

function shingles(text: string) {
  const chars = Array.from(text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' '))
  const set = new Set<string>()
  // A shared topic or short speaker prefix is weak evidence of duplicate content.
  for (let i = 4; i < chars.length; i++) set.add(chars.slice(i - 4, i + 1).join(''))
  return set
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size > b.size) return jaccard(b, a)
  let overlap = 0
  for (const k of a) if (b.has(k)) overlap++
  return overlap ? overlap / (a.size + b.size - overlap) : 0
}

interface Candidate {
  text: string
  semantic: boolean
}

// Reorder an existing shortlist, without expanding the audience or changing
// the strongest hit. Rare shared phrases can link separate pieces of evidence.
// Only the best association counts: repeated copies do not get multiple votes.
export function rankCompanions<T extends Candidate & { record: MemoryRecord; score: number }>(ranked: T[], slots: number) {
  if (slots < 2 || ranked.length <= slots) return
  const docs = ranked.map(item => {
    const terms = new Set<string>()
    const text = item.text.toLowerCase()
    for (const match of text.matchAll(/(?=(\p{Script=Han}{2}))|[a-z0-9]+/gu)) terms.add(match[1] ?? match[0])
    return { item, terms }
  })
  const df = new Map<string, number>()
  for (const { terms } of docs) for (const t of terms) df.set(t, (df.get(t) ?? 0) + 1)
  const anchors = docs.slice(0, slots)
  const weights = docs.map(({ item, terms }) => {
    let best = 0
    for (const anchor of anchors) {
      const a = anchor.item.record
      const b = item.record
      if (a.id === b.id || a.scope !== b.scope || a.scopeId !== b.scopeId || !!a.dmOnly !== !!b.dmOnly) continue
      let shared = 0
      for (const t of anchor.terms) if (terms.has(t)) shared += Math.log(docs.length / df.get(t)!)
      if (shared) best = Math.max(best, shared / Math.sqrt(terms.size * anchor.terms.size))
    }
    return { item, score: item.score * (1 + best) }
  })
  // Agreement between the two shortlists takes priority over an association
  // alone. Preserve the best direct hit and keep the original order on ties.
  const related = [weights[0]!, ...weights.slice(1).sort((a, b) => b.score - a.score)]
  const order = fuseRanks(anchors.map(a => a.item.record.id), related.slice(0, slots).map(a => a.item.record.id))
  const position = new Map(order.map((id, i) => [id, i]))
  ranked.sort((a, b) => (position.get(a.record.id) ?? order.length) - (position.get(b.record.id) ?? order.length))
}

// Keep the existing order. Only near-copies wait for a spare slot.
export function diversify<T extends Candidate>(ranked: T[], limit: number, admit: (candidate: T) => boolean) {
  if (limit <= 0) return
  const seen: Set<string>[] = []
  const deferred: T[] = []
  for (const item of ranked) {
    const tokens = shingles(item.text)
    if (!item.semantic && seen.some(previous => jaccard(previous, tokens) >= 0.8)) {
      deferred.push(item)
    } else if (admit(item)) {
      if (--limit <= 0) return
      seen.push(tokens)
    }
  }
  for (const item of deferred) {
    if (admit(item) && --limit <= 0) return
  }
}
