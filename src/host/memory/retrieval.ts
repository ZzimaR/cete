import { diversify, duplicateKey } from './diversity.ts'
import { collectExceptions, type Consolidation } from '../../shared/consolidation.ts'
import { formatRule, readRule } from '../../shared/lesson-rules.ts'
import { supportBonus } from './evidence.ts'
import type { MemoryRecord } from '../../shared/types.ts'
import { estimateTokens } from '../context/budget.ts'
import type { CeteMemoryService } from './service.ts'

/** Content snapshots prevent applying a late relevance decision to an edited record. */
export type SemanticMatch = { content: string; rank: number; version?: number; ignoredPinVersion?: number }
export type SemanticSelection = ReadonlyMap<string, SemanticMatch>

export interface RecallMemoriesOptions {
  botId: string
  roomId?: string
  conversationId?: string
  includeBotMemory?: boolean
  queryText: string
  semanticMatches?: SemanticSelection
  additionalQueries?: string[]
  /** Hold unresolved revisions out of model context, before charging the token budget. */
  holdPendingChanges?: boolean
  originalsOnly?: boolean
  independentReview?: boolean
  inspectOnly?: boolean
  maxRegular?: number
  maxPinned?: number
  tokenBudget?: number
}

export interface RecalledMemoryItem {
  record: MemoryRecord
  content: string
  semantic?: boolean
  truncated?: boolean
  supported?: boolean
  conditional?: boolean
  sourceIds?: string[]
  consolidationId?: string
}

export interface RecallMemoriesResult {
  memories: MemoryRecord[]
  items: RecalledMemoryItem[]
  estimatedTokens: number
  withheld?: boolean
}

const STOP_WORDS = new Set([
  '的', '了', '在', '是', '我', '你', '他', '她', '它', '们', '这', '那', '和', '与', '或',
  '吗', '呢', '吧', '啊', '把', '被', '让', '给', '用', '做', '一个', '一下', '帮我', '请问',
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'have', 'what', 'how', 'please',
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
      for (let i = 0; i <= Math.min(run.length - 2, 16); i += 2) {
        const bg = run.slice(i, i + 2)
        if (!STOP_WORDS.has(bg)) shortSet.add(bg)
      }
    }
  }

  const shortTerms = [...shortSet].slice(0, 24)
  const longTerms = [...longSet].slice(0, 16)
  return { shortTerms, longTerms, allTerms: [...longTerms, ...shortTerms] }
}

// Keep the objective first but reserve search terms for guidance, answers and review criteria.
function recallTerms(query: string, extra: string[] = []) {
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
  const middle = anchors.find(i => i > text.length / 4 && i < text.length * 0.75)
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

// BM25 over just the visible candidates. Terms retain substring matching for CJK and identifiers.
// Cap relevance at one without inflating weak matches shared by every candidate.
function lexicalScores(records: MemoryRecord[], terms: string[]) {
  if (!records.length || !terms.length) return []
  const docs = records.map(record => [record.content, ...(record.tags ?? [])].join(' ').toLowerCase())
  const average = docs.reduce((sum, text) => sum + text.length, 0) / docs.length || 1
  const scores = docs.map(() => 0)
  for (const term of terms) {
    const counts = docs.map(text => text.split(term).length - 1)
    const df = counts.filter(Boolean).length
    if (!df) continue
    const idf = Math.log1p((docs.length - df + 0.5) / (df + 0.5))
    counts.forEach((tf, i) => {
      const lengthFactor = 0.25 + 0.75 * docs[i]!.length / average
      scores[i] = scores[i]! + idf * (2.2 * tf) / (tf + 1.2 * lengthFactor)
    })
  }
  const best = Math.max(1, ...scores)
  return scores.map(score => score / best)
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
 * 1. Query pinned memories, SQL-matched keyword/FTS5 memories, and high-importance preferences separately
 *    (strictly scope-filtered in SQL with no 400-row recency cutoff).
 * 2. Score regular candidates by relevance (50%), importance (20%), recency (15%), usage (15%).
 * 3. Strictly enforce tokenBudget (including on the first memory — truncate or skip when exceeding remaining budget).
 */
export function recallMemories(service: CeteMemoryService, options: RecallMemoriesOptions): RecallMemoriesResult {
  const now = Date.now()
  const maxRegular = options.maxRegular ?? 8
  const maxPinned = options.maxPinned ?? 6
  const tokenBudget = Math.max(0, options.tokenBudget ?? 1500)
  if (tokenBudget < 32) return { memories: [], items: [], estimatedTokens: 0 }

  const scopeOpts = {
    botId: options.botId,
    roomId: options.roomId,
    conversationId: options.conversationId,
    includeBotMemory: options.includeBotMemory !== false,
    nowMs: now,
  }

  const pinned = service.queryScopedPinned(scopeOpts, Math.max(maxPinned * 2, 12))
    .sort((a, b) => scopePriority(b.scope) - scopePriority(a.scope) || b.importance - a.importance || b.updatedAtMs - a.updatedAtMs)


  const { shortTerms, longTerms, allTerms } = recallTerms(options.queryText, options.additionalQueries)

  // Merge candidates from SQL keyword/FTS5 matches + important preferences (or recent if no query terms)
  const candidateMap = new Map<string, MemoryRecord>()
  if (allTerms.length > 0) {
    const matched = service.queryScopedMatches(scopeOpts, { shortTerms, longTerms }, 120, !options.originalsOnly)
    for (const rec of matched.records) candidateMap.set(rec.id, rec)
    for (const pref of service.queryScopedImportantPreferences(scopeOpts, 20)) {
      if (!candidateMap.has(pref.id)) candidateMap.set(pref.id, pref)
    }
  } else {
    for (const rec of service.queryScopedRecent(scopeOpts, 40)) {
      candidateMap.set(rec.id, rec)
    }
  }

  // Reload the selected rows under live SQL visibility, expiration and pending-change rules.
  const semantic = new Map<string, number>()
  if (options.semanticMatches?.size) {
    const visible = new Map(candidateMap)
    for (const rec of service.queryScopedRecent(scopeOpts, options.semanticMatches.size, [...options.semanticMatches.keys()])) visible.set(rec.id, rec)
    for (const rec of visible.values()) {
      const match = options.semanticMatches.get(rec.id)
      if (!match || match.ignoredPinVersion !== undefined || match.content !== rec.content) continue
      if (match.version !== undefined && match.version !== rec.updatedAtMs) continue
      if (match.rank < 0) {
        if (rec.type !== 'preference' || rec.importance < 4) candidateMap.delete(rec.id)
        continue
      }
      candidateMap.set(rec.id, rec)
      semantic.set(rec.id, match.rank)
    }
  }
  for (const p of pinned) candidateMap.delete(p.id)
  const regularPool = [...candidateMap.values()]

  const events = service.supportEvents([...pinned, ...regularPool])
  const lexical = lexicalScores(regularPool, allTerms)
  const scored = regularPool.map((record, index) => {
    const relevance = semantic.has(record.id) ? 1 : lexical[index] ?? 0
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
    || b.score - a.score
    || scopePriority(b.record.scope) - scopePriority(a.record.scope)
    || b.record.updatedAtMs - a.record.updatedAtMs,
  )

  const changes = options.holdPendingChanges
    ? service.pendingChangeIds([...pinned, ...eligible.map(item => item.record)])
    : undefined
  const groups = new Map<string, Consolidation>()
  if (!options.originalsOnly && !options.independentReview) {
    for (const group of service.consolidations.visible(eligible.map(e => e.record))) {
      if (group.checks?.some(c => c.outcome === 'challenged')) continue
      // A read-only check cannot validate a projection. Use the scoped originals
      // until an independent task has corroborated this version.
      if (options.inspectOnly && !group.checks?.some(c => c.outcome === 'supported')) continue
      for (const source of group.sources) groups.set(source.id, group)
    }
  }
  const seen = new Set<string>()
  let withheld = false
  const OVERHEAD_TOKENS = 12
  const MIN_TRUNCATED_CONTENT_TOKENS = 32
  const items: RecalledMemoryItem[] = []
  let usedTokens = 0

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
      ? [rule.base, ...rule.exceptions.map(e => '  例外：' + e.when + ' → ' + e.action)].join('\n')
      : text
    const rawCost = estimateTokens(content) + OVERHEAD_TOKENS
    if (rawCost <= remaining) {
      seen.add(key)
      const supported = sourceIds ? groups.get(rec.id)?.checks?.some(c => c.outcome === 'supported') : events.has(rec.id)
      items.push({ record: rec, content, ...(supported && { supported }), ...(sourceIds && { sourceIds, consolidationId: groups.get(rec.id)!.id }), ...(conditional && { conditional }), ...(semantic.has(rec.id) && { semantic: true }) })
      usedTokens += rawCost
      return true
    }

    // A partial rule could silently drop an exception and invert the answer.
    if (conditional || sourceIds) return false
    // Strict budget enforcement: truncate even the first/pinned memory if it exceeds remaining budget
    const allowedContentTokens = remaining - OVERHEAD_TOKENS
    if (allowedContentTokens < MIN_TRUNCATED_CONTENT_TOKENS) return false
    const clipped = memoryExcerpt(rec.content, allTerms, allowedContentTokens)
    if (!clipped.trim()) return false
    const clippedCost = Math.min(remaining, estimateTokens(clipped) + OVERHEAD_TOKENS)
    seen.add(key)
    items.push({ record: rec, content: clipped, truncated: true, ...(semantic.has(rec.id) && { semantic: true }) })
    usedTokens += clippedCost
    return true
  }

  for (const rec of pinned) {
    if (items.length >= maxPinned || usedTokens >= tokenBudget) break
    tryAdd(rec)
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
  let remaining = maxRegular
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
      if (tryAdd(chosen.record)) remaining--
      ranked.splice(ranked.indexOf(chosen), 1)
    }
  }
  diversify(ranked, remaining, item => tryAdd(item.record, item.text, item.sourceIds))

  return {
    memories: items.map(i => i.record),
    items,
    estimatedTokens: usedTokens,
    ...(withheld ? { withheld } : {}),
  }
}

/**
 * Exact scoped memory search (for explicit tool searches like `cete_memory_search`).
 * Unlike `recallMemories`, this NEVER injects unrelated pinned memories or preferences.
 */
export function searchMemories(service: CeteMemoryService, options: {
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
  for (const p of service.queryScopedPinned(scopeOpts, 50)) {
    const contentLower = p.content.toLowerCase()
    const tagsLower = (p.tags ?? []).map(t => t.toLowerCase())
    const matches = contentLower.includes(queryLower)
      || allTerms.some(t => contentLower.includes(t) || tagsLower.some(tag => tag.includes(t)))
    if (matches) candidateMap.set(p.id, p)
  }

  const matched = service.queryScopedMatches(scopeOpts, {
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
