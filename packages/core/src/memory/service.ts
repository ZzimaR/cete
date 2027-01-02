import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import type { CollabTaskRecord, MemoryRecord, MemoryScope, MessageRecord } from '@cete/contracts/types.ts'
import { canBelongToProject } from '@cete/contracts/projects.ts'
import { CeteError } from '../errors.ts'
import { fileRevision } from '../persistence.ts'
import { isDamagedDatabase, setDatabaseAside } from '../storage/damaged.ts'
import { CodaIndex, installCodaIndex } from './coda/index.ts'
import { installProjectEvidence, isProjectEvidence, ProjectReviews } from './coda/project.ts'
import { Agreements } from './learning/agreements.ts'
import { Consolidations, installConsolidations } from './learning/consolidation.ts'
import { evidenceById, installEvidence, reviewSupport, type LessonRef } from './learning/evidence.ts'
import { containsSecretPattern } from '@cete/contracts/secret-patterns.ts'
import { JudgmentFeedback, installFeedback } from './learning/feedback.ts'
import { DAY_MS, installHistory, retention } from './lifecycle.ts'
import { installOrganization, MemoryOrganization } from './learning/organization.ts'
import { annotatePublications, installPublications, isPublished, linkPublication } from './learning/publications.ts'
import {
  escapeFts5Term, escapeLikePattern, indexRecord, MAX_MEMORY_CONTENT_CHARS,
  normalizeImportance, normalizeScope, normalizeStatus, normalizeTags, normalizeType, rowToRecord,
  type ConfirmPendingInput, type CreateMemoryInput, type ListMemoryFilter, type MemoryRow, type UpdateMemoryInput,
} from './records.ts'
import { configureMemoryDatabase, installMemorySchema, upgradeMemorySchema } from './schema.ts'
import { ScopedMemories, scopeFilter } from './scoped.ts'
import { MemorySources } from './sources.ts'
import { confirmSuggestion, matchSaved, pendingChangeIds } from './learning/suggestions.ts'

/** Extra work that must succeed or fail together with one new record. */
interface InsertSteps {
  before?(db: DatabaseSync, record: MemoryRecord): void
  after?(db: DatabaseSync, record: MemoryRecord): void
}

export class CeteMemoryService {
  private db?: DatabaseSync
  private disposed = false

  private readonly dataDir: string

  constructor(dataDir: string) {
    this.dataDir = dataDir
  }

  readonly feedback = new JudgmentFeedback(() => this.database(), this)
  readonly organization = new MemoryOrganization(() => this.database(), this)
  readonly consolidations = new Consolidations(() => this.database(), this)
  readonly agreements = new Agreements(() => this.database(), this)
  readonly coda = new CodaIndex(() => this.database())
  readonly projects = new ProjectReviews(() => this.database())
  readonly sources = new MemorySources(() => this.database(), this)
  readonly scoped = new ScopedMemories(() => this.database())

  private filename(): string {
    return join(this.dataDir, 'memory.sqlite')
  }

  private database(): DatabaseSync {
    if (this.disposed) throw new CeteError('Memory service is disposed.', 'CETE_ABORTED')
    if (this.db) return this.db
    const sqlite = process.getBuiltinModule?.('node:sqlite') as typeof import('node:sqlite') | undefined
    if (!sqlite) throw new CeteError('Cete memory requires SQLite.', 'CETE_AGENT_UNAVAILABLE')
    mkdirSync(this.dataDir, { recursive: true })
    const revision = fileRevision(this.filename())
    try {
      return this.db = this.open(sqlite)
    } catch (error) {
      if (!isDamagedDatabase(error) || !setDatabaseAside(this.dataDir, 'memory', this.filename(), revision)) throw error
      console.warn('[cete] the memory database is damaged and was replaced')
      return this.db = this.open(sqlite)
    }
  }

  private open(sqlite: typeof import('node:sqlite')): DatabaseSync {
    const db = new sqlite.DatabaseSync(this.filename())
    try {
      db.exec('PRAGMA busy_timeout = 5000')
      const check = db.prepare('PRAGMA quick_check(1)').get()?.quick_check
      if (check !== 'ok') throw Object.assign(Error('Damaged memory database'), { errcode: 11 })
      configureMemoryDatabase(db)
      // One commit instead of one per table. An interrupted upgrade leaves the old version intact.
      db.exec('BEGIN IMMEDIATE')
      this.install(db)
      db.exec('COMMIT')
      return db
    } catch (error) {
      db.close()
      throw error
    }
  }

  private install(db: DatabaseSync): void {
    installMemorySchema(db)
    upgradeMemorySchema(db)
    installHistory(db)
    installPublications(db)
    installEvidence(db)
    installFeedback(db)
    installConsolidations(db)
    installOrganization(db)
    // Only IDs, never deleted text. Prevent the recent chat window from
    // reintroducing a withdrawn quote after a restart.
    db.exec(`CREATE TABLE IF NOT EXISTS memory_withdrawals (
      bot TEXT NOT NULL, session TEXT NOT NULL, message TEXT NOT NULL,
      PRIMARY KEY(bot, session, message)
    ) WITHOUT ROWID`)
    installCodaIndex(db)
    installProjectEvidence(db)
  }

  dispose(): void {
    this.disposed = true
    if (this.db) {
      try { this.db.close() } catch {}
      this.db = undefined
    }
  }

  get(id: string): MemoryRecord | undefined {
    const cleanId = String(id ?? '').trim()
    if (!cleanId) return undefined
    const db = this.database()
    const row = db.prepare('SELECT * FROM memories WHERE id = ?').get(cleanId) as unknown as MemoryRow | undefined
    return row ? rowToRecord(row) : undefined
  }

  require(id: string): MemoryRecord {
    const found = this.get(id)
    if (!found) throw new CeteError(`Memory "${id}" not found.`, 'CETE_NOT_FOUND')
    return found
  }

  create(input: CreateMemoryInput): MemoryRecord {
    return this.insert(input)
  }

  annotatePublications(records: MemoryRecord[]) {
    annotatePublications(this.database(), records)
  }

  publish(source: LessonRef, roomId: string, content: string, pinned = false): MemoryRecord {
    if (!source?.id || !Number.isSafeInteger(source.updatedAtMs) || !roomId?.trim()) {
      throw new CeteError('Missing source version or destination.', 'CETE_INVALID_ARGS')
    }
    if (typeof content !== 'string' || containsSecretPattern(content)) {
      throw new CeteError('请移除结论中的凭据或密钥。', 'CETE_INVALID_ARGS')
    }
    return this.insert({ scope: 'room', scopeId: roomId, type: 'decision', content, pinned }, {
      before: (db, record) => {
        const origin = this.require(source.id)
        if (origin.updatedAtMs !== source.updatedAtMs || origin.status !== 'active' ||
            (origin.expiresAtMs ?? Infinity) <= Date.now() || this.pendingChangeIds([origin]).size) {
          throw new CeteError('来源已变更、过期或待确认，请刷新后重试。', 'CETE_INVALID_ARGS')
        }
        linkPublication(db, origin, record)
      },
    })
  }

  /** Validate and save one record in a single transaction with any related steps. */
  insert(input: CreateMemoryInput, steps: InsertSteps = {}): MemoryRecord {
    const scope = normalizeScope(input.scope)
    const scopeId = scope === 'user' ? undefined : String(input.scopeId ?? '').trim()
    if (scope !== 'user' && !scopeId) {
      throw new CeteError(`scopeId is required for memory scope "${scope}".`, 'CETE_INVALID_ARGS')
    }
    if (input.lessonKind && (!['review', 'rework', 'correction'].includes(input.lessonKind) ||
        !input.sourceConversationId?.trim() || scope === 'user' ||
        (scope === 'room' && (input.lessonKind !== 'correction' || input.sourceConversationId !== scopeId)) ||
        (scope === 'bot' && Boolean(input.dmOnly) !== (input.sourceConversationId === scopeId)))) {
      throw new CeteError('Invalid lesson visibility.', 'CETE_INVALID_ARGS')
    }
    const content = String(input.content ?? '').trim()
    if (!content) throw new CeteError('Memory content is required.', 'CETE_INVALID_ARGS')
    if (content.length > MAX_MEMORY_CONTENT_CHARS) {
      throw new CeteError(`Memory content must be ${MAX_MEMORY_CONTENT_CHARS} characters or fewer.`, 'CETE_INVALID_ARGS')
    }

    const now = Date.now()
    const record: MemoryRecord = {
      ...(input.lessonKind ? { lessonKind: input.lessonKind, lessonTaskId: input.lessonTaskId } : {}),
      id: `mem-${randomUUID().slice(0, 8)}`,
      scope,
      ...(scopeId ? { scopeId } : {}),
      ...(input.projectId && canBelongToProject({ scope, dmOnly: input.dmOnly }) ? { projectId: input.projectId } : {}),
      type: normalizeType(input.type),
      content,
      tags: normalizeTags(input.tags),
      ...(input.sourceMessageId ? { sourceMessageId: String(input.sourceMessageId).trim() } : {}),
      ...(input.sourceSessionId ? { sourceSessionId: String(input.sourceSessionId).trim() } : {}),
      ...(input.sourceConversationId ? { sourceConversationId: String(input.sourceConversationId).trim() } : {}),
      importance: normalizeImportance(input.importance),
      pinned: Boolean(input.pinned),
      ...(scope === 'bot' && input.dmOnly ? { dmOnly: true } : {}),
      status: normalizeStatus(input.status),
      // NULL means no requested pin change, including suggestions created before migration.
      ...((input.suggestedAction === 'update' || input.suggestedAction === 'merge') && typeof input.pinned === 'boolean'
        ? { suggestedPinned: input.pinned } : {}),
      ...(input.suggestedAction ? { suggestedAction: input.suggestedAction } : {}),
      ...(input.targetMemoryId ? { targetMemoryId: String(input.targetMemoryId).trim() } : {}),
      ...(input.previousContent ? { previousContent: String(input.previousContent).trim().slice(0, MAX_MEMORY_CONTENT_CHARS) } : {}),
      createdAtMs: now,
      updatedAtMs: now,
      ...retention(input, now),
    }

    const db = this.database()
    db.exec('BEGIN IMMEDIATE')
    try {
      steps.before?.(db, record)
      db.prepare(`
        INSERT INTO memories (
          id, lesson_kind, lesson_task_id, scope, scope_id, type, content, tags_json,
          source_message_id, source_conversation_id, source_session_id,
          importance, pinned, dm_only, status,
          suggested_action, target_memory_id, previous_content, suggested_pinned,
          created_at_ms, updated_at_ms, last_used_at_ms, expires_at_ms, idle_days, project_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        record.id,
        record.lessonKind ?? null,
        record.lessonTaskId ?? null,
        record.scope,
        record.scopeId ?? null,
        record.type,
        record.content,
        record.tags && record.tags.length > 0 ? JSON.stringify(record.tags) : null,
        record.sourceMessageId ?? null,
        record.sourceConversationId ?? null,
        record.sourceSessionId ?? null,
        record.importance,
        record.pinned ? 1 : 0,
        record.dmOnly ? 1 : 0,
        record.status,
        record.suggestedAction ?? null,
        record.targetMemoryId ?? null,
        record.previousContent ?? null,
        record.suggestedPinned === undefined ? null : Number(record.suggestedPinned),
        record.createdAtMs,
        record.updatedAtMs,
        null,
        record.expiresAtMs ?? null,
        record.idleDays ?? null,
        record.projectId ?? null,
      )
      steps.after?.(db, record)
      this.coda.promoted(record)
      indexRecord(db, record)
      db.exec('COMMIT')
    } catch (err) {
      try { db.exec('ROLLBACK') } catch {}
      throw err
    }
    return record
  }

  update(id: string, patch: UpdateMemoryInput): MemoryRecord {
    const cleanId = String(id ?? '').trim()
    if (!cleanId) throw new CeteError('Memory id is required.', 'CETE_INVALID_ARGS')

    const db = this.database()
    db.exec('BEGIN IMMEDIATE')
    try {
      const row = db.prepare('SELECT * FROM memories WHERE id = ?').get(cleanId) as MemoryRow | undefined
      if (!row) {
        throw new CeteError(`Memory "${cleanId}" not found.`, 'CETE_NOT_FOUND')
      }
      const existing = rowToRecord(row)
      if (patch.expectedUpdatedAtMs !== undefined && existing.updatedAtMs !== patch.expectedUpdatedAtMs) {
        throw new CeteError('该记忆已变更，请刷新后重试。', 'CETE_INVALID_ARGS')
      }
      const scope = patch.scope !== undefined ? normalizeScope(patch.scope) : existing.scope
      const scopeId = scope === 'user'
        ? undefined
        : String(patch.scopeId !== undefined ? patch.scopeId : (existing.scopeId ?? '')).trim()
      if (scope !== 'user' && !scopeId) {
        throw new CeteError(`scopeId is required for memory scope "${scope}".`, 'CETE_INVALID_ARGS')
      }
      const content = patch.content !== undefined ? String(patch.content).trim() : existing.content
      if (!content) throw new CeteError('Memory content cannot be empty.', 'CETE_INVALID_ARGS')
      if (content.length > MAX_MEMORY_CONTENT_CHARS) {
        throw new CeteError(`Memory content must be ${MAX_MEMORY_CONTENT_CHARS} characters or fewer.`, 'CETE_INVALID_ARGS')
      }

      const now = Date.now()
      const tags = patch.tags !== undefined ? normalizeTags(patch.tags) : (existing.tags ?? [])
      const updated: MemoryRecord = {
        ...existing,
        scope,
        ...(scopeId ? { scopeId } : {}),
        type: patch.type !== undefined ? normalizeType(patch.type) : existing.type,
        content,
        tags,
        importance: patch.importance !== undefined ? normalizeImportance(patch.importance) : existing.importance,
        pinned: patch.pinned !== undefined ? Boolean(patch.pinned) : existing.pinned,
        dmOnly: scope === 'bot' ? (patch.dmOnly !== undefined ? Boolean(patch.dmOnly) : Boolean(existing.dmOnly)) : false,
        status: patch.status !== undefined ? normalizeStatus(patch.status) : existing.status,
        updatedAtMs: Math.max(now, existing.updatedAtMs + 1),
        ...retention(patch, now, existing),
      }
      if (patch.projectId !== undefined) updated.projectId = patch.projectId ?? undefined
      // Another audience has its own projects.
      else if (scope !== existing.scope || scopeId !== existing.scopeId) updated.projectId = undefined
      if (!updated.projectId || !canBelongToProject(updated)) delete updated.projectId
      if (isPublished(db, cleanId) && (updated.projectId || scope !== existing.scope || scopeId !== existing.scopeId ||
          updated.content !== existing.content || updated.type !== existing.type ||
          updated.expiresAtMs !== existing.expiresAtMs || updated.idleDays !== existing.idleDays ||
          (updated.status !== existing.status && updated.status !== 'archived'))) {
        throw new CeteError('请从原始记忆重新共享结论。', 'CETE_INVALID_ARGS')
      }
      if (existing.lessonKind && (scope !== existing.scope || scopeId !== existing.scopeId ||
          Boolean(updated.dmOnly) !== Boolean(existing.dmOnly))) {
        throw new CeteError('Lesson visibility cannot be changed.', 'CETE_INVALID_ARGS')
      }
      if (scope === 'user') delete updated.scopeId
      if (!updated.dmOnly) delete updated.dmOnly
      if (!updated.tags || updated.tags.length === 0) delete updated.tags
      if (existing.idleDays && patch.idleDays === undefined) updated.expiresAtMs = existing.expiresAtMs

      const res = db.prepare(`
        UPDATE memories SET
          scope = ?, scope_id = ?, type = ?, content = ?, tags_json = ?,
          importance = ?, pinned = ?, dm_only = ?, status = ?,
          updated_at_ms = ?, expires_at_ms = ?, idle_days = ?, project_id = ?
        WHERE id = ?
      `).run(
        updated.scope,
        updated.scopeId ?? null,
        updated.type,
        updated.content,
        updated.tags && updated.tags.length > 0 ? JSON.stringify(updated.tags) : null,
        updated.importance,
        updated.pinned ? 1 : 0,
        updated.dmOnly ? 1 : 0,
        updated.status,
        updated.updatedAtMs,
        updated.expiresAtMs ?? null,
        updated.idleDays ?? null,
        updated.projectId ?? null,
        updated.id,
      )
      if (Number(res.changes) === 0) {
        throw new CeteError(`Memory "${cleanId}" not found.`, 'CETE_NOT_FOUND')
      }
      indexRecord(db, updated)
      db.exec('COMMIT')
      return updated
    } catch (err) {
      try { db.exec('ROLLBACK') } catch {}
      throw err
    }
  }

  history(id: string) {
    this.require(id)
    return this.database().prepare(
      'SELECT content, replaced_at_ms AS replacedAtMs FROM memory_history WHERE memory_id = ? ORDER BY seq DESC',
    ).all(id) as Array<{ content: string; replacedAtMs: number }>
  }

  archive(id: string): MemoryRecord {
    return this.update(id, { status: 'archived' })
  }

  restore(id: string): MemoryRecord {
    return this.update(id, { status: 'active' })
  }

  matchPendingOrActive(scope: MemoryScope, scopeId: string | undefined, content: string, lessonSource?: string, dmOnly = false, projectId?: string) {
    return matchSaved(this.database(), scope, scopeId, content, lessonSource, dmOnly, projectId)
  }

  /** Approve or dismiss a waiting suggestion. */
  confirmPending(id: string, input: ConfirmPendingInput) {
    return confirmSuggestion(this.database(), id, input)
  }

  /** Only inspect already scoped candidates. Never return a proposal's contents to a model. */
  pendingChangeIds(records: MemoryRecord[], includeConflicts = true): Set<string> {
    return pendingChangeIds(this.database(), records, includeConflicts)
  }

  hasSimilarPendingOrActive(scope: MemoryScope, scopeId: string | undefined, content: string, lessonSource?: string): boolean {
    return !!this.matchPendingOrActive(scope, scopeId, content, lessonSource)
  }

  retireReviewSuggestion(taskId: string): void {
    this.database().prepare("DELETE FROM memories WHERE lesson_task_id = ? AND lesson_kind = 'review' AND status = 'pending' AND suggested_action IN ('add','update')").run(taskId)
  }

  remove(id: string): boolean {
    const cleanId = String(id ?? '').trim()
    if (!cleanId) return false
    const db = this.database()
    db.exec('BEGIN IMMEDIATE')
    try {
      db.prepare('DELETE FROM memories_fts WHERE id = ?').run(cleanId)
      db.prepare(`INSERT OR IGNORE INTO memory_withdrawals
          SELECT scope_id, coalesce(source_session_id,''), source_message_id FROM memories
          WHERE id=? AND scope='bot' AND dm_only=1 AND source_conversation_id=scope_id
            AND source_message_id IS NOT NULL`).run(cleanId)
      const res = db.prepare('DELETE FROM memories WHERE id = ?').run(cleanId)
      db.exec('COMMIT')
      return Number(res.changes) > 0
    } catch (err) {
      try { db.exec('ROLLBACK') } catch {}
      throw err
    }
  }

  markUsed(ids: string[]): void {
    if (ids.length === 0) return
    const db = this.database()
    const now = Date.now()
    const stmt = db.prepare(`UPDATE memories SET last_used_at_ms = ?,
      expires_at_ms = CASE WHEN idle_days IS NULL THEN expires_at_ms ELSE ? + idle_days * ? END
      WHERE id = ? AND status = 'active' AND (expires_at_ms IS NULL OR expires_at_ms > ?)`)
    db.exec('BEGIN IMMEDIATE')
    try {
      for (const id of ids) stmt.run(now, now, DAY_MS, id, now)
      db.exec('COMMIT')
    } catch {
      try { db.exec('ROLLBACK') } catch {}
    }
  }

  counts() {
    const db = this.database()
    const rows = db.prepare(`
      SELECT CASE WHEN status = 'active' AND expires_at_ms <= ? THEN 'expired' ELSE status END AS state,
        COUNT(*) AS cnt FROM memories GROUP BY state
    `).all(Date.now()) as Array<{ state: string; cnt: number }>
    const out = { active: 0, pending: 0, archived: 0, expired: 0 }
    for (const row of rows) {
      if (Object.hasOwn(out, row.state)) out[row.state as keyof typeof out] = Number(row.cnt)
    }
    return out
  }

  list(filter?: ListMemoryFilter): MemoryRecord[] {
    const db = this.database()
    const where: string[] = []
    const params: Array<string | number | null> = []

    if (filter?.audience) {
      const scope = scopeFilter(filter.audience)
      where.push(scope.whereSql)
      params.push(...scope.params)
    }
    if (filter?.availability) {
      where.push(filter.availability === 'expired' ? 'expires_at_ms <= ?' : '(expires_at_ms IS NULL OR expires_at_ms > ?)')
      params.push(Date.now())
    }
    if (filter?.lessonsOnly) where.push('lesson_kind IS NOT NULL')
    const status = filter?.status ?? 'active'
    if (status !== 'all') {
      where.push('status = ?')
      params.push(status)
    }
    if (filter?.scope) {
      where.push('scope = ?')
      params.push(filter.scope)
    }
    if (filter?.scopeId) {
      where.push('scope_id = ?')
      params.push(filter.scopeId)
    }
    if (filter?.projectId !== undefined) {
      where.push('project_id IS ?')
      params.push(filter.projectId)
    }
    if (filter?.type) {
      where.push('type = ?')
      params.push(filter.type)
    }
    if (filter?.sourceSessionId) {
      if (filter.sourceSessionId === `legacy:${filter.sourceConversationId}`) where.push('source_session_id IS NULL')
      else {
        where.push('source_session_id = ?')
        params.push(filter.sourceSessionId)
      }
    }
    if (filter?.sourceConversationId) {
      where.push('source_conversation_id = ?')
      params.push(filter.sourceConversationId)
    }
    const query = filter?.query?.trim()
    const limit = Math.min(Math.max(Math.round(filter?.limit ?? 200), 1), 1000)
    const runQuery = (useFts: boolean): MemoryRow[] => {
      const qWhere = [...where]
      const qParams = [...params]
      if (query) {
        const like = `%${escapeLikePattern(query)}%`
        if (!useFts || query.replace(/\0/g, '').length < 3) {
          qWhere.push(`(content LIKE ? ESCAPE '\\' OR COALESCE(tags_json, '') LIKE ? ESCAPE '\\')`)
          qParams.push(like, like)
        } else {
          qWhere.push(`(id IN (SELECT id FROM memories_fts WHERE memories_fts MATCH ?) OR content LIKE ? ESCAPE '\\')`)
          qParams.push(escapeFts5Term(query), like)
        }
      }
      const sql = `
        SELECT *, EXISTS (SELECT 1 FROM memory_history WHERE memory_id = memories.id) AS has_history FROM memories
        ${qWhere.length > 0 ? `WHERE ${qWhere.join(' AND ')}` : ''}
        ORDER BY pinned DESC, updated_at_ms DESC
        LIMIT ?
      `
      qParams.push(limit)
      return db.prepare(sql).all(...qParams) as unknown as MemoryRow[]
    }

    let rows: MemoryRow[]
    try {
      rows = runQuery(Boolean(query && query.replace(/\0/g, '').length >= 3))
    } catch {
      rows = runQuery(false)
    }
    const records = rows.map(rowToRecord)
    const evidence = this.supportEvents(records)
    for (const record of records) {
      const times = evidence.get(record.id)
      if (!times) continue
      record.supportCount = times.length
      record.lastSupportedAtMs = Math.max(...times)
    }
    return records
  }

  supportEvents(records: MemoryRecord[]) {
    return evidenceById(this.database(), records)
  }

  recordSupport(task: CollabTaskRecord, guidance: string, refs: LessonRef[], includeRole: boolean) {
    const supports = reviewSupport(task, guidance)
    if (!supports) return
    const db = this.database()
    db.exec('BEGIN IMMEDIATE')
    try {
      const records: MemoryRecord[] = []
      for (const ref of refs) {
        const m = this.get(ref.id)
        if (!m?.lessonKind || m.updatedAtMs !== ref.updatedAtMs || m.status !== 'active' ||
            (m.expiresAtMs ?? Infinity) <= Date.now() || m.dmOnly ||
            m.sourceConversationId !== task.conversationId || m.lessonTaskId === task.id) continue
        const visible = m.scope === 'room' ? m.scopeId === task.conversationId
          : includeRole && m.scope === 'bot' && m.scopeId === task.ownerId
        if (visible && supports(m)) records.push(m)
      }
      const held = this.pendingChangeIds(records)
      const insert = db.prepare('INSERT OR IGNORE INTO lesson_evidence(memory_id, task_id, observed_at_ms) VALUES(?,?,?)')
      // Multiple stages from one handoff share the same underlying observation.
      const source = task.chainId ? 'chain:' + task.chainId : task.parentTaskId || task.id
      for (const m of records) if (!held.has(m.id)) insert.run(m.id, source, task.completedAtMs ?? task.updatedAtMs)
      db.exec('COMMIT')
    } catch (err) {
      try { db.exec('ROLLBACK') } catch {}
      throw err
    }
  }

  // Cache only within this read. A pin can be loaded on every turn but its
  // revision may expire or be withdrawn before the next request.
  markSharedReplies(roomId: string, messages: MessageRecord[]) {
    const outdated = new Map<string, boolean>()
    return messages.map(m => {
      if (m.role === 'bot' && m.reviewTaskId && this.projects.stale(roomId, m.reviewTaskId)) {
        return { ...m, outdatedBasis: true }
      }
      const refs = m.sharedDecisionRefs
      if (!refs?.length || m.role !== 'bot') return m
      const key = JSON.stringify(refs)
      if (!outdated.has(key)) outdated.set(key, this.revisedRoomDecisions(roomId, refs)?.length !== 0)
      return outdated.get(key) ? { ...m, outdatedBasis: true } : m
    })
  }

  // A reply citing a delivery must follow the versions behind that delivery too.
  publicationRefs(refs?: LessonRef[]) {
    if (!refs?.length) return
    const db = this.database()
    const shared = refs.some(isProjectEvidence) ? refs : refs.filter(ref => isPublished(db, ref.id))
    if (shared.length) return shared.map(({ id, updatedAtMs }) => ({ id, updatedAtMs }))
  }

  /** Check only the revisions seen by this delivery, without returning any text. */
  revisedRoomDecisions(roomId: string, refs: { id: string; updatedAtMs: number }[]): string[] | undefined {
    const records: MemoryRecord[] = []
    const changed = new Set<string>()
    for (const ref of refs) {
      if (isProjectEvidence(ref)) {
        if (!this.projects.current(roomId, ref)) return
        continue
      }
      const m = this.get(ref.id)
      if (!m || m.scope !== 'room' || m.scopeId !== roomId || m.type !== 'decision' ||
          m.status !== 'active' || (m.expiresAtMs ?? Infinity) <= Date.now()) return
      if (m.updatedAtMs !== ref.updatedAtMs) changed.add(m.id)
      records.push(m)
    }
    if (!this.pendingChangeIds(records).size) return [...changed]
  }

  /**
   * Archive all active/pending memories belonging to a deleted Bot or Room.
   */
  archiveByScope(scope: 'bot' | 'room', scopeId: string): number {
    const cleanId = String(scopeId ?? '').trim()
    if (!cleanId) return 0
    const db = this.database()
    const now = Date.now()
    db.exec('BEGIN IMMEDIATE')
    try {
      if (scope === 'bot') db.prepare('DELETE FROM coda_sources WHERE bot=?').run(cleanId)
      if (scope === 'bot') db.prepare('DELETE FROM memory_withdrawals WHERE bot=?').run(cleanId)
      if (scope === 'room') db.prepare('DELETE FROM coda_reviews WHERE room=?').run(cleanId)
      const condition = "(scope = ? AND scope_id = ? OR lesson_kind IS NOT NULL AND source_conversation_id = ?) AND status != 'archived'"
      const ids = db.prepare('SELECT id FROM memories WHERE ' + condition).all(scope, cleanId, cleanId) as Array<{ id: string }>
      if (ids.length === 0) {
        db.exec('COMMIT')
        return 0
      }
      const delFts = db.prepare('DELETE FROM memories_fts WHERE id = ?')
      for (const row of ids) delFts.run(row.id)
      const res = db.prepare(
        `UPDATE memories SET status = 'archived', updated_at_ms = ? WHERE ${condition}`,
      ).run(now, scope, cleanId, cleanId)
      db.exec('COMMIT')
      return Number(res.changes)
    } catch (err) {
      try { db.exec('ROLLBACK') } catch {}
      throw err
    }
  }

}
