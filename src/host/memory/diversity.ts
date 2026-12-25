import type { MemoryRecord } from '../../shared/types.ts'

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
