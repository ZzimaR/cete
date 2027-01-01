import { englishStopWords } from '../coda/terms.ts'
import { diversify, rankCompanions, duplicateKey } from './diversity.ts'
import { collectExceptions, type Consolidation } from '@cete/contracts/consolidation.ts'
import { formatRule, readRule } from '@cete/contracts/lesson-rules.ts'
import { supportBonus } from '../learning/evidence.ts'
import { assembleCodaQuotes } from '../coda/assembly.ts'
import type { CodaRead } from '../coda/reader.ts'
import type { CodaQuoteSource, MemoryRecord, MessageRecord } from '@cete/contracts/types.ts'
import { estimateTokens } from '../../context/budget.ts'
import type { MemoryAudience } from '../records.ts'
import type { CeteMemoryService } from '../service.ts'

/** Content snapshots prevent applying a late relevance decision to an edited record. */
export type SemanticMatch = { content: string; rank: number; outside?: boolean; version?: number; ignoredPinVersion?: number }
export type SemanticSelection = ReadonlyMap<string, SemanticMatch>

export interface RecallMemoriesOptions {
  projectId?: string
  privateSession?: string
  botId: string
  roomId?: string
  conversationId?: string
  includeBotMemory?: boolean
  queryText: string
  semanticMatches?: SemanticSelection
  additionalQueries?: string[]
  /** Hold unresolved revisions out of model context, before charging the token budget. */
  holdPendingChanges?: boolean
  includeLocalAgreements?: boolean
  coda?: import('../coda/request.ts').CodaRequest
  codaRead?: CodaRead
  proactive?: boolean
  reminderHistory?: () => MessageRecord[]
  originalsOnly?: boolean
  localOnly?: boolean
  independentReview?: boolean
  inspectOnly?: boolean
  maxRegular?: number
  maxPinned?: number
  tokenBudget?: number
}

export interface RecalledMemoryItem {
  record: MemoryRecord
  bundle?: string
  content: string
  quote?: CodaQuoteSource
  reviewCue?: string
  semantic?: boolean
  truncated?: boolean
  supported?: boolean
  conditional?: boolean
  due?: boolean
  sourceIds?: string[]
  consolidationId?: string
}

export function dueLine(content: string) {
  return `[User commitment due today] ${content} (relative dates count from when they were said, and the latest words win). Answer this turn first. If it still needs doing and has not been mentioned, briefly add the time, what to do and any known destination. Stay silent if it is done, moved again, the user wants no reminder or a strict output format is required. Never do it for the user.`
}

export interface RecallMemoriesResult {
  memories: MemoryRecord[]
  items: RecalledMemoryItem[]
  estimatedTokens: number
  withheld?: boolean
  incomplete?: boolean
}

const STOP_WORDS = new Set([
  '的', '了', '在', '是', '我', '你', '他', '她', '它', '们', '这', '那', '和', '与', '或',
  '吗', '呢', '吧', '啊', '把', '被', '让', '给', '用', '做', '一个', '一下', '帮我', '请问',
  ...englishStopWords,
])

/**
 * Extract search terms from mixed Chinese/English text:
 * - ASCII/alphanumeric words (>= 2 chars)
 * - Continuous CJK runs plus 2-char and 3-char sliding tokens so 2-char CJK words match reliably.
 */
export function extractSearchTerms(text: string): { shortTerms: string[]; longTerms: string[]; allTerms: string[] } {
  const clean = String(text ?? '').trim().toLowerCase()
  if (!clean) return { shortTerms: [], longTerms: [], allTerms: [] }

  const shortSet = new Set<string>()
  const longSet = new Set<string>()

  // 1. Latin / numeric tokens
  const latinMatches = clean.match(/[a-z0-9_.-]{2,32}/g) ?? []
  for (const token of latinMatches) {
    if (STOP_WORDS.has(token)) continue
    if (token.length >= 3) longSet.add(token)
    else shortSet.add(token)
  }

  // 2. CJK runs
  const cjkRuns = clean.match(/[\u4e00-\u9fff]{2,}/g) ?? []
  for (const run of cjkRuns) {
    if (run.length === 2) {
      if (!STOP_WORDS.has(run)) shortSet.add(run)
    } else if (run.length <= 6) {
      longSet.add(run)
      // Also emit 2-char bigrams for partial keyword hits
      for (let i = 0; i <= run.length - 2; i++) {
        const bg = run.slice(i, i + 2)
        if (!STOP_WORDS.has(bg)) shortSet.add(bg)
      }
    } else {
      // Longer Chinese clause: emit 3-char trigrams (for FTS5) and 2-char bigrams (bounded)
      for (let i = 0; i <= Math.min(run.length - 3, 18); i++) {
        longSet.add(run.slice(i, i + 3))
      }
      for (let i = 0; i < run.length - 1; i++) {
        const bg = run.slice(i, i + 2)
        if (!STOP_WORDS.has(bg)) shortSet.add(bg)
      }
    }
  }

  // Sample across long messages instead of dropping the end of a request.
  const sample = (set: Set<string>) => {
    const terms = [...set]
    const cap = 48
    return terms.length <= cap ? terms
      : Array.from({ length: cap }, (_, i) => terms[Math.round(i * (terms.length - 1) / (cap - 1))]!)
  }
  const shortTerms = sample(shortSet)
  const longTerms = sample(longSet)
  return { shortTerms, longTerms, allTerms: [...longTerms, ...shortTerms] }
}

// Loose similarity must not turn an accidental pair of fragments into a
// whole history. Match a source word (also in compounds) or independent
// Han characters within one source, never across different conversations.
function hasAgreementClue(records: MemoryRecord[], terms: string[]) {
  const han = new Set(terms.join('').match(/\p{Script=Han}/gu)?.filter(c => !STOP_WORDS.has(c)))
  return records.some(m => {
    const text = [m.content, ...(m.tags ?? [])].join(' ').toLowerCase()
    const words = text.match(/[a-z0-9]{3,}/g) ?? []
    if (words.some(w => !STOP_WORDS.has(w) && terms.some(t => t.startsWith(w)))) return true
    let hits = 0
    for (const c of han) if (text.includes(c) && ++hits >= 3) return true
    return false
  })
}

// Keep the objective first but reserve search terms for guidance, answers and review criteria.
export function recallTerms(query: string, extra: string[] = []) {
  const primary = extractSearchTerms(query)
  if (!extra.length) return primary
  const others = extra.slice(0, 20).map(text => extractSearchTerms(text.slice(0, 2048)))
  function mix(field: 'shortTerms' | 'longTerms', cap: number) {
    const chosen = new Set(primary[field].slice(0, 5))
    for (let i = 0; i < cap && chosen.size < cap; i++) {
      for (const source of [primary, ...others]) {
        const term = source[field][i]
        if (term) chosen.add(term)
        if (chosen.size === cap) break
      }
    }
    return [...chosen]
  }
  const shortTerms = mix('shortTerms', 24)
  const longTerms = mix('longTerms', 16)
  return { shortTerms, longTerms, allTerms: [...longTerms, ...shortTerms] }
}

// Keep both boundaries and the best matching passage. Avoid cutting a long record
// down to its preamble when the concluding condition is what matters.
export function memoryExcerpt(text: string, terms: string[], budget: number) {
  if (estimateTokens(text) <= budget) return text
  const marker = ' … '
  const lower = text.toLowerCase()
  const anchors = terms.map(term => lower.indexOf(term)).filter(i => i >= 0)
  // A match just outside the first or last quarter can still be outside
  // both retained edges. Keep the most central available anchor.
  const center = text.length / 2
  const middle = anchors.filter(i => i > 0)
    .sort((a, b) => Math.abs(a - center) - Math.abs(b - center))[0]
  const join = (size: number) => {
    const edge = Math.floor(size / (middle === undefined ? 2 : 3))
    const chunks = [text.slice(0, edge)]
    if (middle !== undefined) {
      const offset = Math.max(edge, Math.min(middle - Math.floor(edge / 3), text.length - 2 * edge))
      chunks.push(text.slice(offset, offset + edge))
    }
    chunks.push(text.slice(text.length - edge))
    return chunks.map(chunk => chunk.replace(/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/g, '')).join(marker)
  }
  let low = 0
  let high = text.length
  while (low < high) {
    const n = Math.ceil((low + high) / 2)
    if (estimateTokens(join(n)) <= budget) low = n
    else high = n - 1
  }
  return join(low)
}

// Keep corpus statistics local to this recall. A shared Han character may
// help order phrase matches, but must never admit an unrelated memory.
export function bm25(rows: Iterable<{ id: string; text: string; aliases?: string; key?: string }>, terms: string[], limit: number) {
  const features = new Set(terms.filter(Boolean))
  for (const term of terms) {
    if (/^\p{Script=Han}+$/u.test(term)) for (const ch of term) features.add(ch)
  }
  const postings = Array.from(features, term => ({ term, word: /^[a-z]+$/.test(term), hits: [] as number[] }))
  const documents: Array<{ id: string; key?: string; length: number; score: number; matched: boolean }> = []
  let total = 0
  for (const { id, text, aliases, key } of rows) {
    const doc = { id, key, length: text.length, score: 0, matched: false }
    total += text.length
    for (const { term, word, hits } of postings) {
      let start = text.indexOf(term)
      // The short fact index is a second route to the same source. A
      // paraphrase cannot dilute the original or vote for it twice.
      if (start < 0 && !aliases?.includes(term)) continue
      let count = 0
      while (start >= 0) {
        if (!word || !/[a-z0-9]/.test(text[start - 1] ?? '') && !/[a-z0-9]/.test(text[start + term.length] ?? '')) count++
        start = text.indexOf(term, start + term.length)
      }
      if (!count && !aliases?.includes(term)) continue
      if (term.length > 1) doc.matched = true
      hits.push(documents.length, count)
    }
    documents.push(doc)
  }

  const n = documents.length
  const average = total / n || 1
  for (const { hits } of postings) {
    const df = hits.length / 2
    const idf = Math.log1p((n - df + 0.5) / (df + 0.5))
    for (let i = 0; i < hits.length; i += 2) {
      const doc = documents[hits[i]!]!
      const tf = hits[i + 1]!
      const k = 1.2 * (0.25 + 0.75 * doc.length / average)
      // An alias-only hit gets one occurrence at average document length.
      doc.score += idf * (tf ? (2.2 * tf) / (tf + k) : 1)
    }
  }
  const ranked = documents.filter(d => d.matched).sort((a, b) => b.score - a.score)
  const best = Math.max(1, ranked[0]?.score ?? 0)
  const scores = new Map<string, number>()
  const seen = new Set<string>()
  for (const doc of ranked) {
    if (scores.size >= limit) break
    if (doc.key && seen.has(doc.key)) continue
    if (doc.key) seen.add(doc.key)
    scores.set(doc.id, doc.score / best)
  }
  return scores
}

function lexicalScores(records: MemoryRecord[], terms: string[]) {
  const rows = records.map(r => ({ id: r.id, text: [r.content, ...(r.tags ?? [])].join(' ').toLowerCase() }))
  const scores = bm25(rows, terms, records.length)
  return records.map(r => scores.get(r.id) ?? 0)
}

export function recallCandidates(service: CeteMemoryService, scope: MemoryAudience,
  terms: ReturnType<typeof extractSearchTerms>, limit: number, distinct: boolean) {
  const { shortTerms, longTerms } = terms
  // Keep literal substring matching for filenames and other identifiers.
  const han = shortTerms.some(t => /\p{Script=Han}/u.test(t))
  const words = terms.allTerms.map(t => t.replace(/^\.+|\.+$/g, '')).filter(Boolean)
  if (!han && (!words.length || words.some(w => !/^[a-z0-9]+$/.test(w)))) {
    return { records: service.scoped.matches(scope, terms, limit, distinct).records }
  }
  // Bigram coverage is independent of word boundaries. Do not count longer
  // overlapping CJK windows again as independent signals.
  function* rows() {
    for (const r of service.scoped.lexicon(scope)) {
      yield { id: r.id, text: r.content.toLowerCase(), aliases: r.tags_json?.toLowerCase(),
        key: distinct ? duplicateKey(r) : undefined }
    }
  }
  const scores = han
    ? bm25(rows(), [...shortTerms, ...longTerms.filter(t => !/\p{Script=Han}/u.test(t))], limit)
    : service.scoped.words(scope, words, limit, distinct)
  const records = service.scoped.recent(scope, limit, [...scores.keys()])
  records.sort((a, b) => scores.get(b.id)! - scores.get(a.id)!)
  return { records, scores }
}

function recencyScore(timestampMs: number | undefined, nowMs: number): number {
  if (!timestampMs) return 0.2
  const ageDays = Math.max(0, (nowMs - timestampMs) / 86_400_000)
  return 1 / (1 + ageDays / 14)
}

function scopePriority(scope: MemoryRecord['scope']): number {
  if (scope === 'room') return 3
  if (scope === 'bot') return 2
  return 1
}

/**
 * Scope-filtered hybrid memory recall:
 * 1. Apply SQL visibility before ranking, then combine lexical hits, pins and important preferences.
 * 2. Score regular candidates by relevance (50%), importance (20%), recency (15%), usage (15%).
 * 3. Strictly enforce tokenBudget (including on the first memory — truncate or skip when exceeding remaining budget).
 */
export function recallMemories(service: CeteMemoryService, options: RecallMemoriesOptions): RecallMemoriesResult {
  const now = Date.now()
  const maxRegular = options.maxRegular ?? 8
  const maxPinned = options.maxPinned ?? 6
  const tokenBudget = Math.max(0, options.tokenBudget ?? 1500)
  if (tokenBudget < 32) return { memories: [], items: [], estimatedTokens: 0 }

  const focus = options.codaRead?.()
  if (options.codaRead && (!focus || focus.mode === 'closed' || focus.bot !== options.botId ||
      options.privateSession !== undefined && options.privateSession !== focus.session ||
      options.roomId || options.includeBotMemory === false || !options.includeLocalAgreements ||
      !options.reminderHistory || options.inspectOnly || options.independentReview || options.originalsOnly ||
      options.conversationId && options.conversationId !== options.botId)) {
    return { memories: [], items: [], estimatedTokens: 0 }
  }

  const scopeOpts = {
    // A date is not a standing instruction. The due channel below is the
    // only automatic route. Explicit memory searches remain available.
    omitCommitments: true,
    excludedIds: options.coda?.excludedIds,
    codaSession: focus?.session,
    privateSession: focus ? undefined : options.privateSession,
    botId: options.botId,
    localOnly: options.localOnly,
    projectId: options.projectId,
    roomId: options.roomId,
    conversationId: options.conversationId,
    includeBotMemory: options.includeBotMemory !== false,
    nowMs: now,
  }

  const pinned = service.scoped.pinned(scopeOpts, Math.max(maxPinned * 2, 12))
    .filter(r => !focus || focus.allowNative(r))
    .sort((a, b) => scopePriority(b.scope) - scopePriority(a.scope) || b.importance - a.importance || b.updatedAtMs - a.updatedAtMs)

  // Only a direct chat can surface one local commitment. A failed turn or
  // a context preview must not consume the reminder.
  let due: MemoryRecord | undefined
  let dueContent: string | undefined
  if ((!focus || (options.proactive && !focus.agenda.length)) && options.reminderHistory && !scopeOpts.roomId && scopeOpts.includeBotMemory &&
      (!options.conversationId || options.conversationId === options.botId) &&
      !options.originalsOnly && !options.inspectOnly && !options.independentReview && maxRegular > 0) {
    const read = options.reminderHistory
    let messages: MessageRecord[] | undefined
    const history = () => messages ??= read()
    due = service.agreements.nextCommitment(options.botId, history, now, options.projectId, options.privateSession)
    if (due) {
      const details = service.agreements.commitmentDetails(due, history)
      dueContent = details.length ? `Latest words: ${due.content}; excerpts of the original commitment (unchanged parts only): ${details.join(' / ')}` : due.content
    }
  }

  const terms = recallTerms(options.queryText, options.additionalQueries)
  const { allTerms } = terms
  let corpusScores: Map<string, number> | undefined

  // Important preferences can remain relevant without a literal match.
  const candidateMap = new Map<string, MemoryRecord>()
  const ranking = options.coda?.ranking
  if (ranking) {
    // Re-attest after optional asynchronous relevance and freshness checks.
    const live = new Map(service.scoped.recent(scopeOpts, ranking.length, ranking.map(m => m.id))
      .map(m => [m.id, m]))
    const ordered = ranking.filter(m => {
      const fresh = live.get(m.id)
      return fresh && fresh.updatedAtMs === m.updatedAtMs && fresh.content === m.content && (!focus || focus.allowNative(m))
    })
    corpusScores = new Map(ordered.map((m, i) => [m.id, 1 / (i + 1)]))
    for (const row of ordered) candidateMap.set(row.id, row)
    for (const pref of service.scoped.preferences(scopeOpts, 20)) candidateMap.set(pref.id, pref)
  } else if (allTerms.length > 0) {
    const matched = recallCandidates(service, scopeOpts, terms, 120, !options.originalsOnly)
    if (options.coda) options.coda.trace.lexical = matched.records.length
    corpusScores = matched.scores
    for (const rec of matched.records) candidateMap.set(rec.id, rec)
    for (const pref of service.scoped.preferences(scopeOpts, 20)) {
      if (!candidateMap.has(pref.id)) candidateMap.set(pref.id, pref)
    }
  } else {
    for (const rec of service.scoped.recent(scopeOpts, 40)) {
      candidateMap.set(rec.id, rec)
    }
  }

  // Reload the selected rows under live SQL visibility, expiration and pending-change rules.
  const semantic = new Map<string, number>()
  const excluded = new Set<string>()
  if (!focus && options.semanticMatches?.size) {
    const visible = new Map(candidateMap)
    for (const rec of service.scoped.recent(scopeOpts, options.semanticMatches.size, [...options.semanticMatches.keys()])) visible.set(rec.id, rec)
    for (const rec of visible.values()) {
      const match = options.semanticMatches.get(rec.id)
      if (!match || match.ignoredPinVersion !== undefined || match.content !== rec.content) continue
      if (match.version !== undefined && match.version !== rec.updatedAtMs) continue
      if (match.rank < 0) {
        if (match.outside || rec.type !== 'preference' || rec.importance < 4) excluded.add(rec.id)
        continue
      }
      candidateMap.set(rec.id, rec)
      semantic.set(rec.id, match.rank)
    }
  }
  // A model ranks a single note out of context. For a learned agreement
  // use the whole topic as evidence, including changes expressed differently.
  const topics = new Map<string, string>()
  const bundles = new Map<string, MemoryRecord[]>()
  // The user may be talking about something entirely different. Treat a due
  // item as a separate, local query and keep its results out of regular ranking.
  const supporting: MemoryRecord[] = []
  if (due) {
    const local = { ...scopeOpts, codaSession: undefined, privateSession: options.privateSession, localOnly: true }
    const linked = service.agreements.peers(local, [due.id]).map(p => p.record)
    const matches = recallCandidates(service, local, recallTerms(dueContent ?? due.content, due.tags), maxRegular, true)
    const evidence = new Map<string, MemoryRecord>()
    for (const r of [...linked, ...matches.records]) {
      if ((r.type === 'decision' || r.type === 'fact') && r.sourceConversationId === options.botId &&
          !r.lessonKind && !r.pinned && !excluded.has(r.id)) evidence.set(r.id, r)
    }
    supporting.push(...evidence.values())
  }
  if (focus) {
    // Never expand Coda sources via cached judgments, topic peers or
    // consolidated summaries. Only independent, curated records remain.
    for (const [id, m] of candidateMap) if (!focus.allowNative(m)) candidateMap.delete(id)
  } else if (!options.originalsOnly) {
    const hits = [...candidateMap.values(), ...pinned].filter(r =>
      r.type === 'decision' || (r.type === 'fact' && r.sourceMessageId)).map(r => r.id)
    const peers = service.agreements.peers(scopeOpts, hits.concat(supporting.map(r => r.id)))
    const primary = new Set(peers.filter(p => candidateMap.has(p.record.id) || p.record.pinned).map(p => p.topic))
    for (const { record, topic } of peers) {
      topics.set(record.id, topic)
      const bundle = bundles.get(topic) ?? []
      bundle.push(record)
      bundles.set(topic, bundle)
      if (!record.pinned && primary.has(topic)) candidateMap.set(record.id, record)
    }
  }
  for (const id of excluded) if (!topics.has(id)) candidateMap.delete(id)
  for (const p of pinned) candidateMap.delete(p.id)
  if (due) candidateMap.delete(due.id)
  const regularPool = [...candidateMap.values()]

  const events = service.supportEvents([...pinned, ...regularPool])
  const lexical = corpusScores
    ? regularPool.map(r => corpusScores.get(r.id) ?? 0)
    : lexicalScores(regularPool, allTerms)
  const strength = new Map<string, number>()
  regularPool.forEach((record, index) => {
    const topic = topics.get(record.id)
    if (topic) strength.set(topic, Math.max(strength.get(topic) ?? 0, semantic.has(record.id) ? 1 : lexical[index] ?? 0))
  })
  const scored = regularPool.map((record, index) => {
    const topic = topics.get(record.id)
    const relevance = topic ? strength.get(topic)! : semantic.has(record.id) ? 1 : lexical[index] ?? 0
    const importanceNorm = (record.importance - 1) / 4
    const updatedNorm = recencyScore(record.updatedAtMs, now)
    const usedNorm = recencyScore(record.lastUsedAtMs, now)

    const score =
      relevance * 0.50
      + importanceNorm * 0.20
      + updatedNorm * 0.15
      + usedNorm * 0.15
      + (relevance > 0 ? supportBonus(events.get(record.id), now) : 0)

    return { record, relevance, score }
  })

  const eligible = allTerms.length > 0
    ? scored.filter(item => item.relevance > 0 || (item.record.type === 'preference' && item.record.importance >= 4))
    : scored

  eligible.sort((a, b) =>
    (semantic.get(a.record.id) ?? Infinity) - (semantic.get(b.record.id) ?? Infinity)
    || (ranking ? b.relevance - a.relevance : 0)
    || b.score - a.score
    || scopePriority(b.record.scope) - scopePriority(a.record.scope)
    || b.record.updatedAtMs - a.record.updatedAtMs,
  )

  const changes = options.holdPendingChanges
    ? service.pendingChangeIds([...pinned, ...eligible.map(item => item.record), ...supporting])
    : undefined
  const groups = new Map<string, Consolidation>()
  if (!focus && !options.originalsOnly && !options.independentReview) {
    for (const group of service.consolidations.visible(eligible.map(e => e.record))) {
      if (group.checks?.some(c => c.outcome === 'challenged')) continue
      // A read-only check cannot validate a projection. Use the scoped originals
      // until an independent task has corroborated this version.
      if (options.inspectOnly && !group.checks?.some(c => c.outcome === 'supported')) continue
      for (const source of group.sources) groups.set(source.id, group)
    }
  }
  const seen = new Set<string>()
  let withheld = !!options.coda?.withheld
  let incomplete = false
  const OVERHEAD_TOKENS = 12
  const MIN_TRUNCATED_CONTENT_TOKENS = 32
  const items: RecalledMemoryItem[] = []
  let usedTokens = 0

  const limits = new Map<string, number>()
  const tryAdd = (rec: MemoryRecord, text = rec.content, sourceIds?: string[]): boolean => {
    if (changes?.has(rec.id)) {
      withheld = true
      return false
    }
    const key = duplicateKey(rec, text)
    if (!options.originalsOnly && seen.has(key)) return false
    const remaining = tokenBudget - usedTokens
    if (remaining <= OVERHEAD_TOKENS) return false

    // Model-facing conditions are predicates, not quoted entity names.
    // Budget the exact presentation and keep each rule indivisible.
    const rule = (rec.lessonKind || sourceIds) && readRule(text)
    const conditional = Boolean(rule && rule.exceptions.length)
    const content = rule && conditional
      ? [rule.base, ...rule.exceptions.map(e => '  Exception: ' + e.when + ' → ' + e.action)].join('\n')
      : text
    const rawCost = estimateTokens(rec === due ? dueLine(content) : content) + OVERHEAD_TOKENS
    // Background edits need the complete source. Never expand an excerpt
    // back into a full record after accounting for the context budget.
    const whole = !!options.coda || conditional || sourceIds || options.originalsOnly || rec.type === 'preference' || rec === due || topics.has(rec.id)
    const allowance = whole ? remaining : Math.min(remaining, limits.get(rec.id) ?? remaining)
    if (rawCost <= allowance) {
      seen.add(key)
      const supported = sourceIds ? groups.get(rec.id)?.checks?.some(c => c.outcome === 'supported') : events.has(rec.id)
      items.push({ record: rec, content, ...(supported && { supported }), ...(sourceIds && { sourceIds, consolidationId: groups.get(rec.id)!.id }), ...(conditional && { conditional }), ...(semantic.has(rec.id) && { semantic: true }) })
      usedTokens += rawCost
      return true
    }

    // A partial rule could silently drop an exception and invert the answer.
    if (whole) {
      if (options.coda) options.coda.trace.truncated++
      return false
    }
    const allowedContentTokens = allowance - OVERHEAD_TOKENS
    if (allowedContentTokens < MIN_TRUNCATED_CONTENT_TOKENS) return false
    const clipped = memoryExcerpt(rec.content, allTerms, allowedContentTokens)
    if (!clipped.trim()) return false
    const clippedCost = Math.min(remaining, estimateTokens(clipped) + OVERHEAD_TOKENS)
    seen.add(key)
    items.push({ record: rec, content: clipped, truncated: true, ...(semantic.has(rec.id) && { semantic: true }) })
    usedTokens += clippedCost
    return true
  }

  const projected = new Set<string>()
  const distinct = new Set<string>()
  const ranked = eligible.flatMap<{ record: MemoryRecord; score: number; semantic: boolean; text: string; sourceIds?: string[] }>(({ record, score }) => {
    const group = groups.get(record.id)
    const candidate = { record, score, semantic: semantic.has(record.id), text: record.content }
    if (!group) {
      const key = duplicateKey(record)
      if (!options.originalsOnly && distinct.has(key)) return []
      distinct.add(key)
      return [candidate]
    }
    if (projected.has(group.id)) return []
    projected.add(group.id)
    const sourceIds = group.sources.map(s => s.id)
    const exceptions = collectExceptions(sourceIds.map(id => candidateMap.get(id)!))!
    return [{ ...candidate, text: formatRule({ base: group.summary, exceptions }), sourceIds }]
  })
  if (!ranking && !options.originalsOnly && !semantic.size && !changes?.size && terms.shortTerms.some(t => /\p{Script=Han}/u.test(t))) {
    rankCompanions(ranked, maxRegular)
  }
  // The user may have supplied a condition and a correction in separate
  // turns. Spend slots and tokens on the entire linked record or skip it.
  let remaining = maxRegular
  let pins = maxPinned
  const handled = new Set<string>()
  const admit = (item: Pick<typeof ranked[number], 'record' | 'text' | 'sourceIds'>) => {
    if (item.record.pinned ? pins <= 0 : remaining <= 0) return false
    const topic = !item.sourceIds && topics.get(item.record.id)
    const bundle = topic && bundles.get(topic)
    if (bundle && bundle.length > 1) {
      if (handled.has(topic)) return false
      handled.add(topic)
      const cost = bundle.reduce((sum, r) => sum + estimateTokens(r.content) + OVERHEAD_TOKENS, 0)
      const pinCount = bundle.filter(r => r.pinned).length
      if (bundle.some(r => changes?.has(r.id))) {
        withheld = true
        return false
      }
      if (pinCount > pins || bundle.length - pinCount > remaining || cost > tokenBudget - usedTokens) {
        incomplete = true
        return false
      }
      for (const rec of bundle) if (tryAdd(rec)) items.at(-1)!.bundle = topic
      remaining -= bundle.length - pinCount
      pins -= pinCount
      return true
    }
    if (!tryAdd(item.record, item.text, item.sourceIds)) return false
    if (item.record.pinned) pins--
    else remaining--
    return true
  }
  for (const record of pinned) {
    if (pins <= 0 || usedTokens >= tokenBudget) break
    admit({ record, text: record.content })
  }
  if (due && remaining > 0 && tryAdd(due, dueContent)) {
    items[items.length - 1]!.due = true
    remaining--
  }
  if (focus) {
    // A verified local quote cannot displace a matching curated constraint.
    if (ranking) {
      for (const item of [...ranked]) {
        if ((item.record.type === 'constraint' || item.record.type === 'decision') && admit(item)) {
          ranked.splice(ranked.indexOf(item), 1)
        }
      }
    }
    const quotes = assembleCodaQuotes(focus, remaining, tokenBudget - usedTokens, OVERHEAD_TOKENS)
    if (options.coda) options.coda.trace.truncated += focus.evidence.length + focus.agenda.length - quotes.items.length
    items.push(...quotes.items)
    usedTokens += quotes.tokens
    remaining -= quotes.items.length
  }
  // Reserve a usable excerpt per source, then finish higher ranked records
  // before spending any spare space on fragments that still won't fit.
  const floor = OVERHEAD_TOKENS + MIN_TRUNCATED_CONTENT_TOKENS
  const leading = ranked.filter(c => !changes?.has(c.record.id) && !handled.has(topics.get(c.record.id) ?? '')).slice(0, remaining)
  let spare = tokenBudget - usedTokens
  for (const { record, text, sourceIds } of leading) {
    const cost = estimateTokens(text) + OVERHEAD_TOKENS
    const whole = sourceIds || record.lessonKind || topics.has(record.id) || record.type === 'preference'
    const base = whole && cost <= spare ? cost : Math.min(cost, floor)
    limits.set(record.id, base)
    spare -= base
  }
  const fragments = []
  for (const { record, text } of leading) {
    const cost = estimateTokens(text) + OVERHEAD_TOKENS
    const extra = cost - limits.get(record.id)!
    if (extra <= spare) {
      limits.set(record.id, cost)
      spare -= extra
    } else if (extra > 0) fragments.push(record.id)
  }
  if (spare > 0) {
    for (const id of fragments) limits.set(id, limits.get(id)! + Math.floor(spare / fragments.length))
  }
  // Reserve one regular slot for a matching room decision. Rank it without
  // private document frequencies or last-used feedback from earlier speakers.
  if (options.roomId && maxRegular > 0 && !semantic.size && !options.originalsOnly) {
    const decisions = ranked.filter(c => c.record.scope === 'room' && c.record.type === 'decision' &&
      !changes?.has(c.record.id) && !c.sourceIds)
    const scores = lexicalScores(decisions.map(c => c.record), allTerms)
    const best = scores.length ? Math.max(...scores) : 0
    if (best > 0) {
      const chosen = decisions.filter((_, i) => scores[i] === best)
        .sort((a, b) => b.record.updatedAtMs - a.record.updatedAtMs || a.record.id.localeCompare(b.record.id))[0]!
      admit(chosen)
      ranked.splice(ranked.indexOf(chosen), 1)
    }
  }
  diversify(ranked, remaining, admit)

  if (items.some(i => i.due)) {
    for (const record of supporting) {
      if (!remaining) break
      if (!seen.has(duplicateKey(record)) && estimateTokens(record.content) + OVERHEAD_TOKENS <= tokenBudget - usedTokens)
        admit({ record, text: record.content })
    }
  }

  // Spend only unused chat capacity. Never replace a ranked result, revive
  // an exclusion, or put a partial background history into the prompt.
  if (!focus && options.includeLocalAgreements && !options.independentReview && !options.inspectOnly &&
      !options.originalsOnly && allTerms.length && !options.semanticMatches?.size && !withheld && !incomplete &&
      !items.some(item => item.sourceIds || item.truncated)) {
    const free = maxRegular - items.filter(i => !i.record.pinned).length
    if (free > 0) {
      const local = service.agreements.local(scopeOpts, maxRegular)
      const extra = local.filter(m => !seen.has(duplicateKey(m)))
      const cost = extra.reduce((sum, m) => sum + estimateTokens(m.content) + OVERHEAD_TOKENS, 0)
      if (extra.length && extra.length <= free && cost <= tokenBudget - usedTokens &&
          hasAgreementClue(local, allTerms) && !service.pendingChangeIds(local).size) {
        for (const record of extra) tryAdd(record)
      }
    }
  }

  return {
    memories: items.map(i => i.record),
    items,
    estimatedTokens: usedTokens,
    ...(withheld ? { withheld } : {}),
    ...(incomplete ? { incomplete } : {}),
  }
}

/**
 * Exact scoped memory search (for explicit tool searches like `cete_memory_search`).
 * Unlike `recallMemories`, this NEVER injects unrelated pinned memories or preferences.
 */
export function searchMemories(service: CeteMemoryService, options: {
  privateSession?: string
  projectId?: string
  botId: string
  roomId?: string
  conversationId?: string
  includeBotMemory?: boolean
  queryText: string
  limit?: number
}): MemoryRecord[] {
  const query = String(options.queryText ?? '').trim()
  if (!query) return []
  const now = Date.now()
  const limit = Math.min(Math.max(options.limit ?? 10, 1), 30)
  const scopeOpts = {
    privateSession: options.privateSession,
    projectId: options.projectId,
    botId: options.botId,
    roomId: options.roomId,
    conversationId: options.conversationId,
    includeBotMemory: options.includeBotMemory !== false,
    nowMs: now,
  }

  const { shortTerms, longTerms, allTerms } = extractSearchTerms(query)
  const queryLower = query.toLowerCase()
  const candidateMap = new Map<string, MemoryRecord>()

  // Include matching pinned records ONLY if they actually match the query
  for (const p of service.scoped.pinned(scopeOpts, 50)) {
    const contentLower = p.content.toLowerCase()
    const tagsLower = (p.tags ?? []).map(t => t.toLowerCase())
    const matches = contentLower.includes(queryLower)
      || allTerms.some(t => contentLower.includes(t) || tagsLower.some(tag => tag.includes(t)))
    if (matches) candidateMap.set(p.id, p)
  }

  const matched = service.scoped.matches(scopeOpts, {
    shortTerms: shortTerms.length > 0 ? shortTerms : [queryLower],
    longTerms,
  }, 100)
  for (const rec of matched.records) candidateMap.set(rec.id, rec)

  const scored = [...candidateMap.values()].map(record => {
    const lowerContent = record.content.toLowerCase()
    const lowerTags = (record.tags ?? []).map(t => t.toLowerCase())
    let hits = 0
    if (lowerContent.includes(queryLower)) hits += 4
    if (matched.ftsHitIds.has(record.id)) hits += 2
    for (const term of longTerms) {
      if (lowerContent.includes(term)) hits += 1.5
      if (lowerTags.some(tag => tag === term || tag.includes(term))) hits += 2
    }
    for (const term of shortTerms) {
      if (lowerContent.includes(term)) hits += 1
      if (lowerTags.some(tag => tag === term)) hits += 2
    }
    return { record, hits }
  }).filter(item => item.hits > 0)

  scored.sort((a, b) => b.hits - a.hits || b.record.importance - a.record.importance || b.record.updatedAtMs - a.record.updatedAtMs)
  return scored.slice(0, limit).map(s => s.record)
}
