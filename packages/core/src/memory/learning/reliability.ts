import type { JudgmentDecision, JudgmentHealth, JudgmentSignal } from '@cete/contracts/types.ts'
import { DAY_MS } from '../lifecycle.ts'

export interface FeedbackEvent {
  memory_id: string
  source_id: string
  version: number
  request_key: string
  signal: JudgmentSignal
  at_ms: number
  reviewer_hash: string | null
}

interface Assessment {
  health?: JudgmentHealth
  decision?: JudgmentDecision
  caution: boolean
}

// Each group belongs to one version, audience and exact request. Repeated votes
// from a single reviewer are correlated. Pre-migration rows lack attribution.
export function assess(events: FeedbackEvent[], now: number): Assessment {
  const supporting = new Set<string>()
  const challenging = new Set<string>()
  const signals = new Set<JudgmentSignal>()
  let lastChallenge = 0
  for (const { signal, reviewer_hash, at_ms } of events) {
    signals.add(signal)
    if (signal === 'returned' || signal === 'misused') {
      lastChallenge = Math.max(lastChallenge, at_ms)
      if (signal === 'returned' && reviewer_hash) challenging.add(reviewer_hash)
    }
    if (signal === 'accepted' && reviewer_hash) supporting.add(reviewer_hash)
  }
  const caution = signals.has('returned') || signals.has('misused')
  const positive = signals.has('accepted')
  const conflict = positive && (caution || signals.has('needed'))
  // A preference applies to communication only. It cannot establish a fact.
  const quiet = signals.has('quiet')
  if (conflict) return { health:'conflict', decision:quiet ? 'quiet' : 'conflict', caution:true }
  if (caution) {
    // A lone challenge blocks one day. After that it is still a warning, not a verdict.
    const block = challenging.size >= 2 || lastChallenge > now - DAY_MS
    const reason = signals.has('misused') ? 'misused' : 'returned'
    return { health:'caution', caution, decision:quiet ? 'quiet' : block ? reason : undefined }
  }
  if (quiet) return { decision:'quiet', caution }
  if (signals.has('needed')) return { decision:'needed', caution }
  if (supporting.size >= 2) return { health:'supported', decision:'accepted', caution }
  return { health:positive ? 'limited' : undefined, caution }
}
