import type { MemoryRecord } from '../../shared/types.ts'

// Equality is deliberately stricter than similarity: case, punctuation,
// numbers and the complete exception list are significant.
export function duplicateKey(m: MemoryRecord, content = m.content) {
  return JSON.stringify([m.scope, m.scopeId, !!m.dmOnly, m.scope === 'bot' && m.lessonKind ? m.sourceConversationId : null, content])
}

function shingles(text: string) {
  const chars = Array.from(text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' '))
  const set = new Set<string>()
  for (let i = 2; i < chars.length; i++) set.add(chars[i - 2]! + chars[i - 1]! + chars[i]!)
  return set
}

function dice(a: Set<string>, b: Set<string>): number {
  if (a.size > b.size) return dice(b, a)
  let overlap = 0
  for (const k of a) if (b.has(k)) overlap++
  return overlap ? 2 * overlap / (a.size + b.size) : 0
}

interface Candidate {
  score: number
  text: string
  semantic: boolean
}

// Greedy maximal marginal relevance. The input already breaks ties by
// semantic rank and scope. Only a successful admission consumes novelty.
export function diversify<T extends Candidate>(ranked: T[], limit: number, admit: (candidate: T) => boolean) {
  const pool = ranked.map(item => ({ item, tokens: shingles(item.text), penalty: 0 }))
  while (pool.length && limit > 0) {
    let best = 0
    if (!pool[0]!.item.semantic) {
      for (let i = 1; i < pool.length; i++) {
        const a = pool[i]!, b = pool[best]!
        if (a.item.score - a.penalty > b.item.score - b.penalty) best = i
      }
    }
    const chosen = pool.splice(best, 1)[0]!
    if (!admit(chosen.item)) continue
    if (--limit <= 0) break
    // Novelty can outweigh recency and usage, but not a full relevance match.
    for (const row of pool) row.penalty = Math.max(row.penalty, 0.35 * dice(chosen.tokens, row.tokens))
  }
}
