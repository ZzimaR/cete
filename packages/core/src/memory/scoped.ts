import type { DatabaseSync } from 'node:sqlite'
import type { MemoryRecord } from '@cete/contracts/types.ts'
import { escapeFts5Term, escapeLikePattern, rowToRecord, type MemoryAudience, type MemoryRow } from './records.ts'

/** The rows one conversation may read. Every scoped query starts from this condition. */
export function scopeFilter(options: MemoryAudience): { whereSql: string; params: Array<string | number> } {
  const now = options.nowMs ?? Date.now()
  const clauses: string[] = [`scope = 'user'`]
  const local = options.roomId ? "scope = 'room'" : "scope = 'bot' AND dm_only = 1"
  const params: Array<string | number> = [now]

  if (options.includeBotMemory) {
    if (options.roomId) {
      clauses.push(`(scope = 'bot' AND scope_id = ? AND dm_only = 0 AND (lesson_kind IS NULL OR source_conversation_id = ?))`)
    } else if (options.conversationId != null && options.conversationId !== options.botId) {
      clauses.push(`(scope = 'bot' AND scope_id = ? AND dm_only = 0 AND lesson_kind IS NULL)`)
    } else {
      clauses.push(`(scope = 'bot' AND scope_id = ? AND (lesson_kind IS NULL OR dm_only = 1))`)
    }
    params.push(options.botId)
    if (options.roomId) params.push(options.roomId)
  }
  if (options.roomId) {
    clauses.push(`(scope = 'room' AND scope_id = ?)`)
    params.push(options.roomId)
  }

  // Keep the Value corpus out of even the native BM25 statistics.
  const curated = options.atlasSession === undefined ? '' : `
    AND (scope <> 'bot' OR dm_only=0 OR source_conversation_id IS NOT scope_id OR lesson_kind IS NOT NULL
      OR (coalesce(source_session_id,'')=? AND (source_message_id IS NULL OR pinned=1
        OR type NOT IN ('fact','decision') OR id NOT IN (SELECT memory_id FROM agreement_members))))`
  if (options.atlasSession !== undefined) params.push(options.atlasSession)
  const session = options.privateSession === undefined ? '' : `
    AND (scope <> 'bot' OR dm_only=0 OR source_conversation_id IS NOT scope_id
      OR lesson_kind IS NOT NULL OR coalesce(source_session_id,'')=?)`
  if (options.privateSession !== undefined) params.push(options.privateSession)
  const project = options.everyProject ? '' : ' AND (project_id IS NULL OR project_id = ?)'
  if (!options.everyProject) params.push(options.projectId ?? '')
  const excluded = options.excludedIds?.length ? ' AND id NOT IN (SELECT value FROM json_each(?))' : ''
  if (excluded) params.push(JSON.stringify(options.excludedIds))
  return {
    whereSql: `status = 'active' AND (expires_at_ms IS NULL OR expires_at_ms > ?) AND (${clauses.join(' OR ')})`
      + curated + session + project + excluded
      + " AND (dm_only=0 OR NOT EXISTS (SELECT 1 FROM memory_withdrawals w WHERE w.bot=scope_id AND w.session=coalesce(source_session_id,'') AND w.message=source_message_id))"
      + (options.omitCommitments ? ' AND id NOT IN (SELECT memory_id FROM memory_commitments)' : '')
      + (options.localOnly ? ' AND ' + local : ''),
    params,
  }
}

// Collapse exact copies before the SQL cap, preserving separate audiences.
function distinctMatches(matches: string, order: string) {
  return `
    SELECT * FROM (SELECT *, ROW_NUMBER() OVER (
      PARTITION BY scope, scope_id, dm_only, CASE WHEN lesson_kind IS NOT NULL THEN source_conversation_id END,
        CASE WHEN type = 'decision' AND source_conversation_id = scope_id THEN source_message_id END, content
      ${order}
    ) AS position FROM (${matches})) WHERE position = 1
  `
}

/** Recall queries limited to what one audience may read. */
export class ScopedMemories {
  private readonly database: () => DatabaseSync

  constructor(database: () => DatabaseSync) {
    this.database = database
  }

  /**
   * Scoped pinned memories (always queried independently of total memory count).
   */
  pinned(options: MemoryAudience, limit = 20): MemoryRecord[] {
    const db = this.database()
    const { whereSql, params } = scopeFilter(options)
    const rows = db.prepare(`
      SELECT * FROM memories
      WHERE ${whereSql} AND pinned = 1
      ORDER BY importance DESC, updated_at_ms DESC
      LIMIT ?
    `).all(...params, limit) as unknown as MemoryRow[]
    return rows.map(rowToRecord)
  }

  /**
   * Scoped high-importance non-pinned preferences.
   */
  preferences(options: MemoryAudience, limit = 20): MemoryRecord[] {
    const db = this.database()
    const { whereSql, params } = scopeFilter(options)
    const rows = db.prepare(`
      SELECT * FROM memories
      WHERE ${whereSql} AND pinned = 0 AND type = 'preference' AND importance >= 4
      ORDER BY importance DESC, updated_at_ms DESC
      LIMIT ?
    `).all(...params, limit) as unknown as MemoryRow[]
    return rows.map(rowToRecord)
  }

  /**
   * Reload currently visible non-pinned records, optionally limited to the ranked IDs.
   */
  recent(options: MemoryAudience, limit = 40, ids?: string[]): MemoryRecord[] {
    const db = this.database()
    const { whereSql, params } = scopeFilter(options)
    const rows = db.prepare(`
      SELECT * FROM memories
      WHERE ${whereSql} AND pinned = 0
        ${ids ? 'AND id IN (SELECT value FROM json_each(?))' : ''}
      ORDER BY updated_at_ms DESC, id
      LIMIT ?
    `).all(...params, ...(ids ? [JSON.stringify(ids)] : []), limit) as unknown as MemoryRow[]
    return rows.map(rowToRecord)
  }

  /**
   * FTS5 ranks using every indexed document, including rows excluded by
   * WHERE. Populate a private in-memory corpus from the audience instead.
   * Roll back the scratch table even on error; never persist a second index.
   */
  words(options: MemoryAudience, words: string[], limit: number, distinct: boolean) {
    const db = this.database()
    const { whereSql, params } = scopeFilter(options)
    const query = words.map(w => '"' + w.replaceAll('"', '""') + '"').join(' OR ')
    const scores = new Map<string, number>()
    if (!query.trim()) return scores
    db.exec('SAVEPOINT recall_words')
    try {
      db.exec("CREATE VIRTUAL TABLE temp.recall_fts USING fts5(content, tags, tokenize='porter unicode61')")
      db.prepare(`
        INSERT INTO temp.recall_fts(rowid, content, tags)
        SELECT rowid, content, tags_json FROM memories WHERE ${whereSql} AND pinned = 0
      `).run(...params)
      const order = 'ORDER BY score DESC, importance DESC, updated_at_ms DESC, id'
      const matches = `
        SELECT m.*, -f.rank AS score FROM temp.recall_fts AS f
        JOIN memories AS m ON m.rowid = f.rowid WHERE recall_fts MATCH ?
      `
      const selected = distinct ? distinctMatches(matches, order) : matches
      const rows = db.prepare(`SELECT id, score FROM (${selected}) ${order} LIMIT ?`)
        .all(query, limit) as Array<{ id: string; score: number }>
      const best = Math.max(1, rows[0]?.score ?? 0)
      for (const row of rows) scores.set(row.id, row.score / best)
      return scores
    } finally {
      db.exec('ROLLBACK TO recall_words; RELEASE recall_words')
    }
  }

  /**
   * Read only the columns needed to rank short CJK terms. SQLite's trigram
   * index cannot match bigrams. Filter before calculating corpus statistics.
   */
  lexicon(options: MemoryAudience) {
    const { whereSql, params } = scopeFilter(options)
    return this.database().prepare(`
      SELECT id, content, tags_json, scope, scope_id AS scopeId, dm_only AS dmOnly,
             lesson_kind AS lessonKind, source_conversation_id AS sourceConversationId, type, source_message_id AS sourceMessageId
      FROM memories WHERE ${whereSql} AND pinned = 0
      ORDER BY importance DESC, updated_at_ms DESC, id
    `).iterate(...params) as unknown as Iterable<Pick<MemoryRecord,
      'id' | 'scope' | 'scopeId' | 'content' | 'lessonKind' | 'sourceConversationId' | 'type' | 'sourceMessageId'> & { dmOnly: number; tags_json: string | null }>
  }

  /**
   * Scoped keyword & FTS5 trigram match across ALL active memories in allowed scopes
   * (no 400-row pre-cutoff, so old memories remain recallable even with thousands of records).
   */
  matches(
    options: MemoryAudience,
    terms: { shortTerms: string[]; longTerms: string[] },
    limit = 120,
    diversify = false,
  ): { records: MemoryRecord[]; ftsHitIds: Set<string> } {
    const db = this.database()
    const { whereSql, params } = scopeFilter(options)
    const ftsHitIds = new Set<string>()
    const resultsById = new Map<string, MemoryRecord>()

    // FTS5 rank uses the entire index, even when a WHERE clause hides other rooms.
    // Count distinct matched terms per ID. Corpus statistics belong to the scoped reranker.
    const indexed = [...new Set(terms.longTerms.filter(t => t.length >= 3))].slice(0, 16)
    if (indexed.length) {
      const query = indexed.map(escapeFts5Term).join(' OR ')
      const hits = indexed.map(() => '(instr(lower(f.content), ?) > 0 OR instr(lower(f.tags), ?) > 0)').join(' + ')
      const values = indexed.flatMap(term => [term.toLowerCase(), term.toLowerCase()])
      const rows = db.prepare(`
        SELECT m.* FROM memories_fts f JOIN memories m USING(id)
        WHERE memories_fts MATCH ? AND ${whereSql} AND pinned = 0
        ORDER BY ${hits} DESC, updated_at_ms DESC, m.id LIMIT ?
      `).all(query, ...params, ...values, limit) as unknown as MemoryRow[]
      for (const row of rows) {
        ftsHitIds.add(row.id)
        resultsById.set(row.id, rowToRecord(row))
      }
    }

    // A repeated message can exhaust even the pre-ranking candidate cap.
    // In that case reserve the fallback pass for distinct visible originals.
    const crowded = diversify && resultsById.size >= limit && new Set([...resultsById.values()].map(m => m.content)).size < limit

    // 2. Scoped substring match for short terms (1-2 CJK chars) and long terms fallback,
    //    ordered by hit count DESC so multi-term matches beat single common-word matches even across >400 records.
    // Keep the full bounded query. With several sources interleaved, a second
    // prefix cut can discard every subject term while retaining generic criteria.
    const likeTerms = [...terms.shortTerms.slice(0, 24), ...terms.longTerms.slice(0, 16)]
    if (likeTerms.length > 0 && (crowded || resultsById.size < limit || terms.shortTerms.length > 0)) {
      const matchClauses: string[] = []
      const matchParams: Array<string | number> = []
      const scoreTerms: string[] = []
      const scoreParams: Array<string | number> = []
      for (const term of likeTerms) {
        const like = `%${escapeLikePattern(term.toLowerCase())}%`
        matchClauses.push(`(LOWER(content) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(tags_json, '')) LIKE ? ESCAPE '\\')`)
        matchParams.push(like, like)
        scoreTerms.push(`(CASE WHEN LOWER(content) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(tags_json, '')) LIKE ? ESCAPE '\\' THEN 1 ELSE 0 END)`)
        scoreParams.push(like, like)
      }
      const matches = `
        SELECT *, (${scoreTerms.join(' + ')}) AS hits FROM memories
        WHERE ${whereSql} AND pinned = 0 AND (${matchClauses.join(' OR ')})
      `
      const order = 'ORDER BY hits DESC, importance DESC, updated_at_ms DESC, id'
      const read = (unique: boolean) => {
        const sql = unique ? distinctMatches(matches, order) : matches
        return db.prepare(sql + ' ' + order + ' LIMIT ?')
          .all(...scoreParams, ...params, ...matchParams, limit) as unknown as MemoryRow[]
      }
      let rows = read(crowded)
      if (diversify && !crowded && rows.length === limit && new Set(rows.map(r => r.content)).size < limit) rows = read(true)
      for (const row of rows) {
        if (!resultsById.has(row.id)) resultsById.set(row.id, rowToRecord(row))
      }
    }

    return { records: [...resultsById.values()], ftsHitIds }
  }
}
