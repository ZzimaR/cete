import { containsSecretPattern } from '@cete/contracts/secret-patterns.ts'
import type { CodaTrace, MemoryRecord } from '@cete/contracts/types.ts'
import { confidential } from './decision.ts'
import { bm25, recallTerms, type RecallMemoriesOptions } from '../recall/retrieval.ts'
import type { CeteMemoryService } from '../service.ts'

export function codaEnabled() { return process.env.CETE_CODA !== '0' }

function source(m: MemoryRecord) {
  // Independent manual edits may cite the same message. Collapse exact copies only.
  return m.sourceMessageId && m.sourceConversationId && !m.lessonKind
    ? JSON.stringify([m.scope, m.scopeId, m.dmOnly, m.projectId, m.sourceConversationId, m.sourceSessionId, m.sourceMessageId, m.content])
    : m.id
}

// A request owns the permitted corpus and its lexical ranking. Never put IDs or
// document text into the aggregate diagnostics kept in conversation history.
export class CodaRequest {
  readonly started = performance.now()
  readonly trace: CodaTrace = { route: 'empty', lexical: 0, duplicates: 0,
    filtered: 0, truncated: 0, tokens: 0, elapsedMs: 0 }
  excludedIds: string[] = []
  withheld = false
  ranking?: MemoryRecord[]
  private expiry = Infinity
  private stamp = ''

  valid(db: CeteMemoryService) {
    return Date.now() < this.expiry && this.stamp === JSON.stringify(db.sources.version())
  }

  prepare(db: CeteMemoryService, options: RecallMemoriesOptions,
    journal?: { session: string; quotes: MemoryRecord[]; allow: (m: MemoryRecord) => boolean }) {
    const { botId, roomId, projectId, conversationId, privateSession, queryText } = options
    const scope = { localOnly: options.localOnly, botId, roomId, projectId, conversationId, privateSession, codaSession: journal?.session,
      includeBotMemory: options.includeBotMemory !== false, omitCommitments: true }
    this.stamp = JSON.stringify(db.sources.version())
    const regular = db.scoped.recent(scope, -1)
    const pins = db.scoped.pinned(scope, -1)
    const all = [...regular, ...pins]
    const held = db.pendingChangeIds(all)
    const blocked = new Set<string>()
    const terms = recallTerms(queryText, options.additionalQueries)
    const filters = { held: 0, sensitive: 0, source: 0 }
    for (const m of all) {
      const reason = held.has(m.id) ? 'held'
        : (containsSecretPattern(m.content) || (m.scope === 'bot' && m.dmOnly && confidential.test(m.content))) ? 'sensitive'
        : journal && !journal.allow(m) ? 'source' : undefined
      if (reason) {
        filters[reason]++
        blocked.add(m.id)
        if (held.has(m.id) && (m.pinned || terms.allTerms.some(t => m.content.toLowerCase().includes(t)))) this.withheld = true
      } else this.expiry = Math.min(this.expiry, m.expiresAtMs ?? Infinity)
    }
    this.excludedIds = [...blocked]
    this.trace.filtered = blocked.size
    if (blocked.size) this.trace.filters = filters
    for (const quote of journal?.quotes ?? []) this.expiry = Math.min(this.expiry, quote.expiresAtMs ?? Infinity)
    // Conventional memories already have a scoped FTS path.
    if (!journal?.quotes.length || !terms.allTerms.length || queryText.length > 1600) return
    const records = [...journal.quotes, ...regular.filter(m => !blocked.has(m.id))]
    const unique = new Map<string, MemoryRecord>()
    for (const m of records) if (!unique.has(source(m))) unique.set(source(m), m)
    const corpus = [...unique.values()]
    this.trace.duplicates = records.length - corpus.length
    const byId = new Map(corpus.map(m => [m.id, m]))
    const scores = bm25(corpus.map(m => ({ id: m.id, text: m.content.toLowerCase(),
      aliases: m.tags?.join(' ').toLowerCase() })), terms.allTerms, 120)
    this.ranking = [...scores.keys()].map(id => byId.get(id)!)
    this.trace.lexical = this.ranking.length
    this.trace.route = this.ranking.length ? 'lexical' : 'empty'
  }
}
