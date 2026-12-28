import { annotatePublications, installPublications, isPublished, linkPublication } from './publications.ts'
import { containsSecretPattern } from './extraction.ts'
import { configureMemoryDatabase, installMemorySchema } from './schema.ts'
import { JudgmentFeedback, installFeedback } from './feedback.ts'
import { conflictTargets, installOrganization, MemoryOrganization } from './organization.ts'
import { Consolidations, installConsolidations } from './consolidation.ts'
import { evidenceById, installEvidence, reviewSupport, type LessonRef } from './evidence.ts'
import type { CollabTaskRecord } from '@cete/contracts/types.ts'
import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import type { MessageRecord, MemoryRecord, MemoryScope, MemoryStatus, MemorySuggestionAction, MemoryType } from '@cete/contracts/types.ts'
import { calendarDates, DAY_MS, installHistory, retention } from './lifecycle.ts'
import { CeteError } from '../errors.ts'
import { fileRevision } from '../persistence.ts'
import { isDamagedDatabase, setDatabaseAside } from '../storage/damaged.ts'

const MAX_MEMORY_CONTENT_CHARS = 4_000
const MAX_TAGS = 16

export interface CreateMemoryInput {
  lessonKind?: MemoryRecord['lessonKind']
  lessonTaskId?: string
  scope: MemoryScope
  scopeId?: string
  type?: MemoryType
  content: string
  tags?: string[]
  sourceMessageId?: string
  sourceConversationId?: string
  sourceSessionId?: string
  importance?: number
  pinned?: boolean
  dmOnly?: boolean
  status?: MemoryStatus
  suggestedAction?: MemorySuggestionAction
  targetMemoryId?: string
  previousContent?: string
  idleDays?: number | null
  expiresAtMs?: number | null
}

export interface ConfirmPendingInput {
  action: 'approve' | 'dismiss' | 'replace'
  scope?: MemoryScope
  scopeId?: string
  type?: MemoryType
  content?: string
  pinned?: boolean
}

export interface UpdateMemoryInput {
  expectedUpdatedAtMs?: number
  idleDays?: number | null
  scope?: MemoryScope
  scopeId?: string
  type?: MemoryType
  content?: string
  tags?: string[]
  importance?: number
  pinned?: boolean
  dmOnly?: boolean
  status?: MemoryStatus
  expiresAtMs?: number | null
}

export interface ListMemoryFilter {
  audience?: MemoryAudience
  availability?: 'current' | 'expired'
  scope?: MemoryScope
  scopeId?: string
  status?: MemoryStatus | 'all'
  type?: MemoryType
  sourceConversationId?: string
  sourceSessionId?: string
  lessonsOnly?: boolean
  query?: string
  limit?: number
}

export interface MemoryAudience {
  privateSession?: string
  atlasSession?: string
  omitCommitments?: boolean
  /** Background edits may target only records owned by this conversation. */
  localOnly?: boolean
  botId: string
  roomId?: string
  /** The original conversation follows a request across teammate consultations. */
  conversationId?: string
  includeBotMemory: boolean
  nowMs?: number
}

interface MemoryRow {
  has_history?: number
  lesson_kind: MemoryRecord['lessonKind'] | null
  lesson_task_id: string | null
  id: string
  scope: string
  scope_id: string | null
  type: string
  content: string
  tags_json: string | null
  source_message_id: string | null
  source_conversation_id: string | null
  source_session_id: string | null
  importance: number
  pinned: number
  dm_only: number
  status: string
  suggested_action: string | null
  target_memory_id: string | null
  previous_content: string | null
  suggested_pinned: number | null
  created_at_ms: number
  updated_at_ms: number
  last_used_at_ms: number | null
  idle_days: number | null
  expires_at_ms: number | null
}

function normalizeScope(raw: unknown): MemoryScope {
  if (raw === 'user' || raw === 'bot' || raw === 'room') return raw
  throw new CeteError(`Invalid memory scope "${String(raw)}"; expected "user", "bot", or "room".`, 'CETE_INVALID_ARGS')
}

function normalizeType(raw: unknown): MemoryType {
  if (raw === 'preference' || raw === 'fact' || raw === 'decision' || raw === 'constraint' || raw === 'summary') {
    return raw
  }
  return 'fact'
}

function normalizeStatus(raw: unknown): MemoryStatus {
  if (raw === 'pending' || raw === 'active' || raw === 'archived') return raw
  return 'active'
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

function normalizeTags(raw?: string[]): string[] {
  if (!Array.isArray(raw)) return []
  const out: string[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    const clean = String(item ?? '').trim().slice(0, 40)
    if (!clean) continue
    const key = clean.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(clean)
    if (out.length >= MAX_TAGS) break
  }
  return out
}

function normalizeImportance(raw?: number): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 3
  return Math.min(Math.max(Math.round(raw), 1), 5)
}

function rowToRecord(row: MemoryRow): MemoryRecord {
  let tags: string[] = []
  if (row.tags_json) {
    try {
      const parsed = JSON.parse(row.tags_json)
      if (Array.isArray(parsed)) tags = parsed.map(String).filter(Boolean)
    } catch {}
  }
  return {
    id: row.id,
    ...(row.has_history && { hasHistory: true }),
    ...(row.lesson_kind ? { lessonKind: row.lesson_kind } : {}),
    ...(row.lesson_task_id ? { lessonTaskId: row.lesson_task_id } : {}),
    scope: row.scope as MemoryScope,
    ...(row.scope_id ? { scopeId: row.scope_id } : {}),
    type: row.type as MemoryType,
    content: row.content,
    ...(tags.length > 0 ? { tags } : {}),
    ...(row.source_message_id ? { sourceMessageId: row.source_message_id } : {}),
    ...(row.source_session_id ? { sourceSessionId: row.source_session_id } : {}),
    ...(row.source_conversation_id ? { sourceConversationId: row.source_conversation_id } : {}),
    importance: row.importance,
    pinned: Boolean(row.pinned),
    ...(row.dm_only ? { dmOnly: true } : {}),
    status: row.status as MemoryStatus,
    ...(row.suggested_action ? { suggestedAction: row.suggested_action as MemorySuggestionAction } : {}),
    ...(row.target_memory_id ? { targetMemoryId: row.target_memory_id } : {}),
    ...(row.suggested_pinned != null ? { suggestedPinned: Boolean(row.suggested_pinned) } : {}),
    ...(row.previous_content ? { previousContent: row.previous_content } : {}),
    createdAtMs: row.created_at_ms,
    updatedAtMs: row.updated_at_ms,
    ...(row.last_used_at_ms ? { lastUsedAtMs: row.last_used_at_ms } : {}),
    ...(row.idle_days ? { idleDays: row.idle_days } : {}),
    ...(row.expires_at_ms != null ? { expiresAtMs: row.expires_at_ms } : {}),
  }
}

export function escapeFts5Term(term: string): string {
  return `"${term.replace(/\0/g, '').replace(/"/g, '""')}"`
}

function escapeLikePattern(term: string): string {
  return term.replace(/[\\%_]/g, '\\$&')
}

export class CeteMemoryService {
  private db?: DatabaseSync
  private disposed = false

  constructor(private readonly dataDir: string, private readonly atlasEnabled = () => false) {}

  readonly feedback = new JudgmentFeedback(() => this.database(), this)
  readonly organization = new MemoryOrganization(() => this.database(), this)
  readonly consolidations = new Consolidations(() => this.database(), this)

  private filename(): string {
    return join(this.dataDir, 'memory.sqlite')
  }

  private database(): DatabaseSync {
    if (this.disposed) throw new CeteError('Memory service is disposed.', 'CETE_ABORTED')
    if (this.db) return this.db
    const sqlite = process.getBuiltinModule?.('node:sqlite') as typeof import('node:sqlite') | undefined
    if (!sqlite) throw new CeteError('Cete memory requires SQLite in the DSH runtime.', 'CETE_AGENT_UNAVAILABLE')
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
    // Forward-compatible column migration for existing memory.sqlite files
    const cols = new Set(
      (db.prepare('PRAGMA table_info(memories)').all() as Array<{ name: string }>).map(c => c.name),
    )
    if (!cols.has('source_session_id')) db.exec('ALTER TABLE memories ADD COLUMN source_session_id TEXT')
    if (!cols.has('lesson_kind')) db.exec('ALTER TABLE memories ADD COLUMN lesson_kind TEXT')
    if (!cols.has('lesson_task_id')) db.exec('ALTER TABLE memories ADD COLUMN lesson_task_id TEXT')
    db.exec('CREATE INDEX IF NOT EXISTS idx_memory_lessons ON memories(lesson_task_id) WHERE lesson_task_id IS NOT NULL')
    if (!cols.has('suggested_action')) db.exec('ALTER TABLE memories ADD COLUMN suggested_action TEXT')
    if (!cols.has('target_memory_id')) db.exec('ALTER TABLE memories ADD COLUMN target_memory_id TEXT')
    if (!cols.has('previous_content')) db.exec('ALTER TABLE memories ADD COLUMN previous_content TEXT')
    if (!cols.has('suggested_pinned')) db.exec('ALTER TABLE memories ADD COLUMN suggested_pinned INTEGER')
    db.exec("CREATE INDEX IF NOT EXISTS idx_memories_target_pending ON memories(target_memory_id) WHERE status = 'pending'")
    if (!cols.has('idle_days')) db.exec('ALTER TABLE memories ADD COLUMN idle_days INTEGER')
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
  }

  private syncFts(db: DatabaseSync, record: MemoryRecord): void {
    db.prepare('DELETE FROM memories_fts WHERE id = ?').run(record.id)
    if (record.status === 'active') {
      db.prepare('INSERT INTO memories_fts (id, content, tags) VALUES (?, ?, ?)').run(
        record.id,
        record.content,
        (record.tags ?? []).join(' '),
      )
    }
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
    return this.insert({ scope: 'room', scopeId: roomId, type: 'decision', content, pinned }, source)
  }

  private insert(input: CreateMemoryInput, origin?: LessonRef, agreement?: {
    related?: MemoryRecord; starts?: number; retain?: string[]
  }): MemoryRecord {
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
      const related = agreement?.related
      if (related) {
        const active = this.require(related.id)
        if (!active.sourceMessageId || active.updatedAtMs !== related.updatedAtMs || active.content !== related.content ||
            active.scope !== scope || active.scopeId !== scopeId || active.sourceConversationId !== scopeId ||
            !!active.dmOnly !== !!record.dmOnly || !['decision', 'fact'].includes(active.type) || active.lessonKind ||
            active.status !== 'active' || (active.expiresAtMs ?? Infinity) <= now || this.pendingChangeIds([active]).size) {
          throw new CeteError('约定已变化，无法关联。', 'CETE_INVALID_ARGS')
        }
      }
      if (origin) {
        const source = this.require(origin.id)
        if (source.updatedAtMs !== origin.updatedAtMs || source.status !== 'active' ||
            (source.expiresAtMs ?? Infinity) <= Date.now() || this.pendingChangeIds([source]).size) {
          throw new CeteError('来源已变更、过期或待确认，请刷新后重试。', 'CETE_INVALID_ARGS')
        }
        linkPublication(db, source, record)
      }
      db.prepare(`
        INSERT INTO memories (
          id, lesson_kind, lesson_task_id, scope, scope_id, type, content, tags_json,
          source_message_id, source_conversation_id, source_session_id,
          importance, pinned, dm_only, status,
          suggested_action, target_memory_id, previous_content, suggested_pinned,
          created_at_ms, updated_at_ms, last_used_at_ms, expires_at_ms, idle_days
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
      )
      if (agreement && record.status === 'active') {
        const join = db.prepare('INSERT OR IGNORE INTO agreement_members(memory_id, topic) VALUES (?, ?)')
        if (related) join.run(related.id, related.id)
        const parent = related && db.prepare('SELECT topic FROM agreement_members WHERE memory_id=?').get(related.id)
        join.run(record.id, parent?.topic ?? record.id)
        // Preserve the evidence topic before retiring its old calendar entry.
        // A new observation can join the same topic without rescheduling it.
        if (agreement.starts !== undefined) {
          if (related && db.prepare('SELECT 1 FROM memory_commitments WHERE memory_id=?').get(related.id)) {
            this.reschedule(db, related, record.id, agreement.retain ?? [])
          }
          db.prepare('INSERT INTO memory_commitments(memory_id, starts) VALUES (?, ?)').run(record.id, agreement.starts)
        }
      }
      this.syncFts(db, record)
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
      if (isPublished(db, cleanId) && (scope !== existing.scope || scopeId !== existing.scopeId ||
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
          updated_at_ms = ?, expires_at_ms = ?, idle_days = ?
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
        updated.id,
      )
      if (Number(res.changes) === 0) {
        throw new CeteError(`Memory "${cleanId}" not found.`, 'CETE_NOT_FOUND')
      }
      this.syncFts(db, updated)
      db.exec('COMMIT')
      return updated
    } catch (err) {
      try { db.exec('ROLLBACK') } catch {}
      throw err
    }
  }

  isAgreement(id: string) {
    return !!this.database().prepare('SELECT 1 FROM agreement_members WHERE memory_id=?').get(id)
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

  /**
   * Approve or dismiss a pending memory suggestion (supporting ADD / UPDATE / MERGE / ARCHIVE).
   * Executes check + mutation + cleanup inside ONE single `BEGIN IMMEDIATE` transaction:
   * - Guards `status === 'pending'` so an already-confirmed memory can never be deleted by a stale dismiss.
   * - For UPDATE / MERGE / ARCHIVE, verifies the target memory still exists, is still `active`,
   *   and matches `previousContent` (when recorded); if modified/archived/deleted, returns `{ stale: true }`
   *   without reactivating, overwriting, or falling back to ADD.
   */
  confirmPending(
    id: string,
    input: ConfirmPendingInput,
  ): { applied?: MemoryRecord; dismissed?: boolean; alreadyHandled?: boolean; stale?: boolean; reason?: string } {
    const cleanId = String(id ?? '').trim()
    if (!cleanId) throw new CeteError('Memory id is required.', 'CETE_INVALID_ARGS')

    const db = this.database()
    const now = Date.now()
    db.exec('BEGIN IMMEDIATE')
    try {
      const row = db.prepare('SELECT * FROM memories WHERE id = ?').get(cleanId) as unknown as MemoryRow | undefined
      if (!row) {
        db.exec('COMMIT')
        return { alreadyHandled: true, ...(input.action !== 'dismiss' && { stale: true }) }
      }
      const pending = rowToRecord(row)
      if (pending.status !== 'pending') {
        db.exec('COMMIT')
        return { alreadyHandled: true, applied: pending }
      }

      if (input.action === 'dismiss') {
        db.prepare('DELETE FROM memories_fts WHERE id = ?').run(pending.id)
        const res = db.prepare(`DELETE FROM memories WHERE id = ? AND status = 'pending'`).run(pending.id)
        db.exec('COMMIT')
        return Number(res.changes) > 0 ? { dismissed: true } : { alreadyHandled: true }
      }

      if (pending.expiresAtMs != null && pending.expiresAtMs <= now) {
        db.exec('COMMIT')
        return { stale: true, reason: '建议已过期，请忽略此建议。' }
      }
      // A similarity match is only a comparison until the user explicitly picks replacement.
      if (input.action === 'replace' && (pending.suggestedAction !== 'add' ||
          !pending.previousContent || !pending.targetMemoryId || pending.lessonKind)) {
        throw new CeteError('This proposal has no replacement target.', 'CETE_INVALID_ARGS')
      }
      const action = input.action === 'replace' ? 'update' : pending.suggestedAction ?? 'add'
      if (action === 'update' || action === 'merge' || action === 'archive') {
        const targetRow = pending.targetMemoryId
          ? (db.prepare('SELECT * FROM memories WHERE id = ?').get(pending.targetMemoryId) as unknown as MemoryRow | undefined)
          : undefined
        if (!targetRow) {
          db.exec('COMMIT')
          return { stale: true, reason: '目标记忆已不存在，建议已过期。请忽略此建议或手动新建记忆。' }
        }
        const target = rowToRecord(targetRow)
        if (action !== 'archive' && isPublished(db, target.id)) {
          db.exec('COMMIT')
          return { stale: true, reason: '请从原始记忆重新共享结论。' }
        }
        if (target.status !== 'active' || (target.expiresAtMs != null && target.expiresAtMs <= now)) {
          db.exec('COMMIT')
          return {
            stale: true,
            applied: target,
            reason: '目标记忆已归档或过期，请检查后再修改。',
          }
        }
        if ((target.lessonKind && target.sourceConversationId !== pending.sourceConversationId) ||
            target.scope !== pending.scope || target.scopeId !== pending.scopeId || Boolean(target.dmOnly) !== Boolean(pending.dmOnly)) {
          db.exec('COMMIT')
          return { stale: true, reason: '目标记忆的归属或可见范围已改变，建议已过期。请忽略此建议。' }
        }
        if (pending.previousContent && target.content.trim() !== pending.previousContent.trim()) {
          db.exec('COMMIT')
          return {
            stale: true,
            applied: target,
            reason: '目标记忆在建议生成后已被修改，建议已过期。请检查最新内容后决定是否忽略。',
          }
        }

        if (action === 'archive') {
          db.prepare('DELETE FROM memories_fts WHERE id = ?').run(target.id)
          db.prepare(`UPDATE memories SET status = 'archived', updated_at_ms = ? WHERE id = ?`).run(now, target.id)
          db.prepare(`DELETE FROM memories WHERE id = ? AND status = 'pending'`).run(pending.id)
          const archivedRow = db.prepare('SELECT * FROM memories WHERE id = ?').get(target.id) as unknown as MemoryRow
          db.exec('COMMIT')
          return { applied: rowToRecord(archivedRow) }
        }

        // UPDATE / MERGE in place inside the same transaction
        const nextContent = (input.content !== undefined ? String(input.content) : pending.content).trim()
        if (!nextContent) throw new CeteError('Memory content cannot be empty.', 'CETE_INVALID_ARGS')
        if (nextContent.length > MAX_MEMORY_CONTENT_CHARS) {
          throw new CeteError(`Memory content must be ${MAX_MEMORY_CONTENT_CHARS} characters or fewer.`, 'CETE_INVALID_ARGS')
        }
        const nextType = input.type !== undefined ? normalizeType(input.type) : target.type
        const tags = pending.tags?.length ? pending.tags : target.tags
        const promote = pending.lessonKind && (pending.scope === 'room' || pending.dmOnly || target.lessonKind)
        // A confirmed conversation revision supersedes the earlier source.
        // Keep task provenance intact when editing a task-derived lesson.
        const reviseSource = promote || (!target.lessonKind && pending.sourceMessageId &&
          pending.sourceConversationId === target.scopeId && (target.scope === 'room' || target.dmOnly))
        const nextPinned = input.pinned !== undefined ? Boolean(input.pinned) : (pending.suggestedPinned ?? target.pinned)
        db.prepare(`
          UPDATE memories SET content = ?, type = ?, pinned = ?, updated_at_ms = ?, tags_json = ?,
            expires_at_ms = CASE WHEN idle_days IS NULL THEN expires_at_ms ELSE ? + idle_days * ? END,
            lesson_kind = ?, lesson_task_id = ?, source_conversation_id = ?, source_session_id = ?, source_message_id = ?
          WHERE id = ? AND status = 'active'
        `).run(nextContent, nextType, nextPinned ? 1 : 0, Math.max(now, target.updatedAtMs + 1),
          tags?.length ? JSON.stringify(tags) : null, now, DAY_MS,
          (promote ? pending.lessonKind : target.lessonKind) ?? null, (promote ? pending.lessonTaskId : target.lessonTaskId) ?? null,
          (reviseSource ? pending.sourceConversationId : target.sourceConversationId) ?? null,
          (reviseSource ? pending.sourceSessionId : target.sourceSessionId) ?? null,
          (reviseSource ? pending.sourceMessageId : target.sourceMessageId) ?? null, target.id)
        const updatedRow = db.prepare('SELECT * FROM memories WHERE id = ?').get(target.id) as unknown as MemoryRow
        const updatedRecord = rowToRecord(updatedRow)
        this.syncFts(db, updatedRecord)
        db.prepare(`DELETE FROM memories WHERE id = ? AND status = 'pending'`).run(pending.id)
        db.exec('COMMIT')
        return { applied: updatedRecord }
      }

      // Default ADD: promote pending suggestion to active memory inside the same transaction
      const nextScope = input.scope !== undefined ? normalizeScope(input.scope) : pending.scope
      const nextScopeId = nextScope === 'user'
        ? undefined
        : String(input.scopeId !== undefined ? input.scopeId : (pending.scopeId ?? '')).trim()
      if (pending.lessonKind && (nextScope !== pending.scope || nextScopeId !== pending.scopeId)) {
        throw new CeteError('Lesson visibility cannot be changed.', 'CETE_INVALID_ARGS')
      }
      if (nextScope !== 'user' && !nextScopeId) {
        throw new CeteError(`scopeId is required for memory scope "${nextScope}".`, 'CETE_INVALID_ARGS')
      }
      const nextContent = (input.content !== undefined ? String(input.content) : pending.content).trim()
      if (!nextContent) throw new CeteError('Memory content cannot be empty.', 'CETE_INVALID_ARGS')
      if (nextContent.length > MAX_MEMORY_CONTENT_CHARS) {
        throw new CeteError(`Memory content must be ${MAX_MEMORY_CONTENT_CHARS} characters or fewer.`, 'CETE_INVALID_ARGS')
      }
      const nextType = input.type !== undefined ? normalizeType(input.type) : pending.type
      const nextPinned = input.pinned !== undefined ? Boolean(input.pinned) : pending.pinned

      db.prepare(`
        UPDATE memories SET
          scope = ?, scope_id = ?, type = ?, content = ?, pinned = ?,
          status = 'active', suggested_action = NULL, target_memory_id = NULL, previous_content = NULL,
          updated_at_ms = ?
        WHERE id = ? AND status = 'pending'
      `).run(nextScope, nextScopeId ?? null, nextType, nextContent, nextPinned ? 1 : 0, now, pending.id)
      const promotedRow = db.prepare('SELECT * FROM memories WHERE id = ?').get(pending.id) as unknown as MemoryRow
      const promoted = rowToRecord(promotedRow)
      this.syncFts(db, promoted)
      db.exec('COMMIT')
      return { applied: promoted }
    } catch (err) {
      try { db.exec('ROLLBACK') } catch {}
      throw err
    }
  }

  hasSimilarPendingOrActive(scope: MemoryScope, scopeId: string | undefined, content: string, lessonSource?: string): boolean {
    return !!this.matchPendingOrActive(scope, scopeId, content, lessonSource)
  }

  commitments(botId: string) {
    const rows = this.database().prepare(`
      SELECT m.*, c.starts FROM memory_commitments c JOIN memories m ON m.id=c.memory_id
      WHERE scope='bot' AND scope_id=? AND source_conversation_id=? AND dm_only=1
        AND status='active' AND expires_at_ms>? ORDER BY c.starts, m.rowid
    `).all(botId, botId, Date.now()) as unknown as Array<MemoryRow & { starts: number }>
    return rows.map(row => ({ record: rowToRecord(row), starts: row.starts }))
  }

  // Only selected ranges travel with a reschedule. Old deadlines and unrelated
  // text never become new memories or enter the search index.
  private spans(owner: MemoryRecord) {
    const rows = this.database().prepare(`
      SELECT s.origin, s.pos, s.size, m.content, m.source_message_id AS messageId
      FROM commitment_spans s JOIN memories m ON m.id=s.origin
      WHERE s.owner=? AND m.status='archived' AND m.scope='bot' AND m.dm_only=1
        AND m.scope_id=? AND m.source_conversation_id=? ORDER BY s.rowid
    `).all(owner.id, owner.scopeId!, owner.scopeId!) as unknown as Array<{
      origin: string; pos: number; size: number; content: string; messageId: string
    }>
    return rows.map(r => ({ ...r, text: r.content.slice(r.pos, r.pos + r.size) }))
  }

  private reschedule(db: DatabaseSync, old: MemoryRecord, id: string, retain: string[]) {
    const sources = [{ origin: old.id, pos: 0, text: old.content }, ...this.spans(old)]
    if (!this.closeCommitment(old)) throw new CeteError('待办已变化。', 'CETE_INVALID_ARGS')
    const save = db.prepare('INSERT OR IGNORE INTO commitment_spans(owner, origin, pos, size) VALUES (?, ?, ?, ?)')
    for (const quote of retain) {
      if (calendarDates(quote).length || /\d\s*[:：]\s*\d|[\d一二三四五六七八九十两]\s*(?:点|时)/u.test(quote) ||
          containsSecretPattern(quote)) continue
      const source = sources.find(s => s.text.includes(quote))
      if (source) save.run(id, source.origin, source.pos + source.text.indexOf(quote), quote.length)
    }
  }

  commitmentDetails(owner: MemoryRecord, history: () => MessageRecord[]) {
    const spans = this.spans(owner)
    if (!spans.length) return []
    const live = new Map(history().filter(m => m.role === 'user' && m.status === 'done' && !m.dmFromBotId)
      .map(m => [m.id, m.text.trim()]))
    return spans.filter(s => live.get(s.messageId) === s.content).map(s => s.text)
  }

  // Same audience as the frozen reader. When Atlas owns calendar decisions,
  // active dated commitments also go through its privacy and timing checks.
  evidenceRecords(botId: string, nowMs: number, session: string): MemoryRecord[] {
    const { whereSql, params } = this.buildScopeFilter({ botId, nowMs, localOnly: true, includeBotMemory: true })
    const rows = this.database().prepare(`
      SELECT * FROM memories WHERE ${whereSql} AND source_conversation_id=?
        AND source_message_id IS NOT NULL AND lesson_kind IS NULL AND pinned=0
        AND type IN ('decision','fact') AND length(content)<=800
        AND coalesce(source_session_id,'')=?
      ORDER BY created_at_ms DESC, rowid DESC LIMIT 16384
    `).all(...params, botId, session) as unknown as MemoryRow[]
    const records = rows.map(rowToRecord)
    const held = this.pendingChangeIds(records)
    return records.filter(r => !held.has(r.id) && !containsSecretPattern(r.content))
  }

  // Metadata only, including unavailable rows. Never hydrate a withdrawn quote.
  protectedSources(bot: string, session: string) {
    const rows = this.database().prepare(`
      SELECT source_message_id AS message FROM memories WHERE scope='bot' AND scope_id=? AND dm_only=1
        AND source_conversation_id=? AND coalesce(source_session_id,'')=? AND source_message_id IS NOT NULL
      UNION SELECT message FROM memory_withdrawals WHERE bot=? AND session=?
    `).all(bot, bot, session, bot, session) as Array<{ message: string }>
    return new Set(rows.map(r => r.message))
  }

  /**
   * Whether each managed source may still appear in the short-term chat window.
   * Saving a message must not erase it from the conversation. Deleting, archiving or
   * holding it must. Automatic commitment expiry only ends its reminders.
   */
  sourceStates(bot: string, session: string, now: number) {
    const db = this.database()
    const states = new Map<string, { withheld: boolean; edited?: string[] }>()
    const rows = db.prepare(`
      SELECT * FROM memories WHERE scope='bot' AND scope_id=? AND dm_only=1
        AND source_conversation_id=? AND coalesce(source_session_id,'')=? AND source_message_id IS NOT NULL
    `).all(bot, bot, session) as unknown as MemoryRow[]
    const held = this.pendingChangeIds(rows.map(rowToRecord))
    const edited = new Set((db.prepare(`SELECT DISTINCT h.memory_id AS id FROM memory_history h
      JOIN memories m ON m.id=h.memory_id WHERE m.scope='bot' AND m.scope_id=?`).all(bot) as Array<{ id: string }>).map(r => r.id))
    const dated = new Set((db.prepare(`SELECT c.memory_id AS id FROM memory_commitments c
      JOIN memories m ON m.id=c.memory_id WHERE m.scope='bot' AND m.scope_id=?`).all(bot) as Array<{ id: string }>).map(r => r.id))
    for (const row of rows) {
      const state = states.get(row.source_message_id!) ?? { withheld: false }
      if (row.status === 'archived' || held.has(row.id) ||
          row.expires_at_ms != null && row.expires_at_ms <= now && !dated.has(row.id)) state.withheld = true
      if (edited.has(row.id)) (state.edited ??= []).push(row.content)
      states.set(row.source_message_id!, state)
    }
    for (const { message } of db.prepare('SELECT message FROM memory_withdrawals WHERE bot=? AND session=?')
      .all(bot, session) as Array<{ message: string }>) states.set(message, { withheld: true })
    return states
  }

  /** Live versions of cited memories. A missing entry was deleted, archived, expired or held. */
  citedVersions(ids: string[], now: number) {
    const rows = this.database().prepare(`SELECT * FROM memories WHERE id IN (SELECT value FROM json_each(?))
      AND status='active' AND (expires_at_ms IS NULL OR expires_at_ms>?)`).all(JSON.stringify(ids), now) as unknown as MemoryRow[]
    const records = rows.map(rowToRecord)
    const held = this.pendingChangeIds(records)
    return new Map(records.filter(r => !held.has(r.id)).map(r => [r.id, r]))
  }

  evidenceVersion() {
    const db = this.database()
    return db.prepare('SELECT total_changes() AS local, data_version AS remote FROM pragma_data_version').get()
  }

  nextCommitment(botId: string, history: () => MessageRecord[], now: number) {
    const open = this.commitments(botId).filter(c => c.starts <= now)
    if (!open.length) return
    const held = this.pendingChangeIds(open.map(c => c.record))
    const sources = new Map(open.map(c => [c.record.sourceMessageId, c.record]))
    const visible = new Set<string>()
    const loaded = new Set<string>()
    for (const message of history()) {
      if (message.status !== 'done') continue
      const source = sources.get(message.id)
      if (source && message.role === 'user' && !message.dmFromBotId && message.text.trim() === source.content) {
        visible.add(source.id)
      }
      if (message.role === 'bot' && message.timestampMs >= open[0]!.starts) {
        for (const item of message.contextTrace?.loadedMemories ?? []) loaded.add(item.id)
      }
    }
    return open.find(({ record: r }) => visible.has(r.id) && !held.has(r.id) && !loaded.has(r.id))?.record
  }

  closeCommitment(record: MemoryRecord) {
    const db = this.database()
    db.exec('SAVEPOINT close_commitment')
    try {
      const changed = this.pendingChangeIds([record]).size ? 0 : Number(db.prepare(`
        UPDATE memories SET status='archived', updated_at_ms=max(updated_at_ms+1, ?)
        WHERE id=? AND updated_at_ms=? AND scope='bot' AND scope_id=? AND dm_only=1
          AND status='active' AND id IN (SELECT memory_id FROM memory_commitments)
      `).run(Date.now(), record.id, record.updatedAtMs, record.scopeId ?? '').changes)
      if (changed) this.syncFts(db, { ...record, status: 'archived' })
      db.exec('RELEASE close_commitment')
      return changed
    } catch (error) {
      db.exec('ROLLBACK TO close_commitment; RELEASE close_commitment')
      throw error
    }
  }

  // Source order is supplied by the host, not the time of model completion.
  agreements(scope: 'bot' | 'room', scopeId: string, history: () => MessageRecord[], beforeSeq: number,
    open: MemoryRecord[] = [], matches: MemoryRecord[] = []) {
    const recent = this.list({ scope, scopeId, sourceConversationId: scopeId,
      availability: 'current', limit: 24 }).filter(m => m.type === 'decision' || m.type === 'fact')
    recent.push(...matches.filter(m => m.scope === scope && m.scopeId === scopeId && m.sourceConversationId === scopeId &&
      (m.type === 'decision' || m.type === 'fact')), ...open)
    if (!recent.length) return []
    const held = this.pendingChangeIds(recent)
    const bySource = new Map(recent.filter(m => m.sourceMessageId && !m.lessonKind && !held.has(m.id) &&
      (scope === 'room' || m.dmOnly) && m.content.length <= 400 && !containsSecretPattern(m.content))
      .map(m => [m.sourceMessageId, m]))
    const ordered: MemoryRecord[] = []
    for (const msg of history()) {
      const m = bySource.get(msg.id)
      if (m && msg.seq < beforeSeq && msg.role === 'user' && !msg.dmFromBotId && msg.status === 'done' &&
          msg.text.trim() === m.content) ordered.push(m)
    }
    let remaining = 800
    // Start with the closest earlier statements, then open commitments
    // and recent context. Restore source order before presenting them.
    const priority = new Set([...matches.slice(0, 4), ...open].map(m => m.id))
    const position = new Map([...priority].map((id, i) => [id, i]))
    const chosen = ordered.slice().reverse().sort((a, b) =>
      (position.get(a.id) ?? Infinity) - (position.get(b.id) ?? Infinity))
      .filter(m => {
        if (m.content.length > remaining) return false
        remaining -= m.content.length
        return true
      }).slice(0, 8)
    return ordered.filter(m => chosen.includes(m))
  }

  // Only supplement a compact revision history. A lone decision or several
  // independent notes do not justify expanding a query to the conversation.
  // Never substitute an arbitrary recent prefix for an oversized set.
  localAgreements(options: MemoryAudience, limit: number): MemoryRecord[] {
    const id = options.roomId ?? options.botId
    if (options.conversationId != null && options.conversationId !== id) return []
    const { whereSql, params } = this.buildScopeFilter({ ...options, localOnly: true })
    const rows = this.database().prepare(`
      SELECT m.*, a.topic FROM memories m JOIN agreement_members a ON a.memory_id = m.id
      WHERE ${whereSql} AND pinned = 0
        AND type IN ('decision', 'fact') AND source_conversation_id = ? AND source_message_id IS NOT NULL
      ORDER BY created_at_ms, m.rowid LIMIT ?
    `).all(...params, id, limit + 1) as unknown as Array<MemoryRow & { topic: string }>
    if (rows.length > limit || new Set(rows.map(r => r.topic)).size === rows.length) return []
    return rows.map(rowToRecord)
  }

  // Read the whole visible topic, including pins. A global row limit can
  // silently lose the oldest condition in one of several competing topics.
  agreementPeers(options: MemoryAudience, hits: string[]) {
    if (!hits.length) return []
    const { whereSql, params } = this.buildScopeFilter(options)
    const rows = this.database().prepare(`
      SELECT m.*, a.topic FROM memories m JOIN agreement_members a ON a.memory_id=m.id
      WHERE ${whereSql} AND a.topic IN (
        SELECT topic FROM agreement_members WHERE memory_id IN (SELECT value FROM json_each(?))
      ) ORDER BY m.updated_at_ms DESC, m.rowid DESC
    `).all(...params, JSON.stringify(hits)) as unknown as Array<MemoryRow & { topic: string }>
    return rows.map(r => ({ record: rowToRecord(r), topic: r.topic }))
  }

  recordAgreement(scope: 'bot' | 'room', scopeId: string, sourceMessageId: string, content: string,
    review: boolean, related?: MemoryRecord, tags?: string[], window?: { start: number; end: number; retain?: string[] },
    type: 'decision' | 'fact' = 'decision', sourceSessionId?: string) {
    if (window && (scope !== 'bot' || review || window.end <= Date.now())) return 0
    const db = this.database()
    const previous = db.prepare(`
      SELECT content FROM memories WHERE scope=? AND scope_id=? AND dm_only=?
      AND status IN ('active','pending') AND (expires_at_ms IS NULL OR expires_at_ms>?)
      AND lesson_kind IS NULL AND coalesce(source_session_id,'')=? ORDER BY created_at_ms DESC, rowid DESC LIMIT 1
    `).get(scope, scopeId, Number(scope === 'bot'), Date.now(), sourceSessionId ?? '')
    if (previous?.content === content || db.prepare(`
      SELECT 1 FROM memories WHERE scope=? AND scope_id=? AND source_conversation_id=? AND source_message_id=? LIMIT 1
    `).get(scope, scopeId, scopeId, sourceMessageId)) return 0
    this.insert({
      scope, scopeId, sourceConversationId: scopeId, sourceMessageId, sourceSessionId,
      type, content, tags, dmOnly: scope === 'bot',
      expiresAtMs: window?.end,
      status: review ? 'pending' : 'active',
      ...(review ? related ? { suggestedAction: 'update', targetMemoryId: related.id, previousContent: related.content }
        : { suggestedAction: 'add' } : {}),
    }, undefined, { related, starts: window?.start, retain: window?.retain })
    return 1
  }

  matchPendingOrActive(scope: MemoryScope, scopeId: string | undefined, content: string, lessonSource?: string, dmOnly = false): 'same' | 'similar' | { id: string; content: string } | undefined {
    const normalize = (s: string) => s.replace(/[\s，。！？、；：“”‘’（）()\[\]【】,.!?;:'"-]+/g, '').toLowerCase()
    const bigrams = (s: string): Set<string> => {
      const set = new Set<string>()
      for (let i = 0; i < s.length - 1; i++) set.add(s.slice(i, i + 2))
      return set
    }
    const norm = normalize(content)
    if (!norm) return
    const normGrams = bigrams(norm)
    const db = this.database()
    // Exact equality must not depend on the size or ordering of the fuzzy shortlist.
    const visible = `scope = ? AND scope_id IS ? AND status IN ('active','pending')
      AND dm_only = ? AND (expires_at_ms IS NULL OR expires_at_ms > ?)
      AND (lesson_kind IS NULL AND ? IS NULL OR source_conversation_id = ?)`
    const params = [scope, scopeId ?? null, Number(dmOnly), Date.now(), lessonSource ?? null, lessonSource ?? null]
    if (db.prepare(`SELECT 1 FROM memories WHERE ${visible} AND content = ? LIMIT 1`).get(...params, content.trim())) return 'same'
    if (lessonSource) return
    const rows = db.prepare(`SELECT id, content, status FROM memories WHERE ${visible} LIMIT 200`)
      .all(...params) as Array<{ id: string; content: string; status: string }>
    const similar = rows.filter(r => {
      const existing = normalize(r.content)
      if (!existing) return false
      if (existing === norm) return true
      if (norm.length >= 8 && (existing.includes(norm) || norm.includes(existing))) return true
      if (normGrams.size >= 4) {
        const exGrams = bigrams(existing)
        let overlap = 0
        for (const g of normGrams) if (exGrams.has(g)) overlap++
        const union = normGrams.size + exGrams.size - overlap
        if (union > 0 && overlap / union >= 0.55) return true
      }
      return false
    })
    const [only] = similar
    if (only && similar.length === 1 && only.status === 'active') return { id: only.id, content: only.content }
    return similar.length ? 'similar' : undefined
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
      if (this.atlasEnabled()) {
        db.prepare(`INSERT OR IGNORE INTO memory_withdrawals
          SELECT scope_id, coalesce(source_session_id,''), source_message_id FROM memories
          WHERE id=? AND scope='bot' AND dm_only=1 AND source_conversation_id=scope_id
            AND source_message_id IS NOT NULL`).run(cleanId)
      }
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
    const params: Array<string | number> = []

    if (filter?.audience) {
      const scope = this.buildScopeFilter(filter.audience)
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
      const refs = m.sharedDecisionRefs
      if (!refs?.length || m.role !== 'bot') return m
      const key = JSON.stringify(refs)
      if (!outdated.has(key)) outdated.set(key, this.revisedRoomDecisions(roomId, refs)?.length !== 0)
      return outdated.get(key) ? { ...m, outdatedBasis: true } : m
    })
  }

  // Only explicitly shared conclusions need withdrawal from conversation history.
  publicationRefs(refs?: LessonRef[]) {
    if (!refs?.length) return
    const db = this.database()
    const shared = refs.filter(ref => isPublished(db, ref.id))
    if (shared.length) return shared.map(({ id, updatedAtMs }) => ({ id, updatedAtMs }))
  }

  /** Check only the revisions seen by this delivery, without returning any text. */
  revisedRoomDecisions(roomId: string, refs: { id: string; updatedAtMs: number }[]): string[] | undefined {
    const records: MemoryRecord[] = []
    const changed = new Set<string>()
    for (const ref of refs) {
      const m = this.get(ref.id)
      if (!m || m.scope !== 'room' || m.scopeId !== roomId || m.type !== 'decision' ||
          m.status !== 'active' || (m.expiresAtMs ?? Infinity) <= Date.now()) return
      if (m.updatedAtMs !== ref.updatedAtMs) changed.add(m.id)
      records.push(m)
    }
    if (!this.pendingChangeIds(records).size) return [...changed]
  }

  /** Only inspect already scoped candidates. Never return a proposal's contents to a model. */
  pendingChangeIds(records: MemoryRecord[], includeConflicts = true): Set<string> {
    if (!records.length) return new Set()
    // Expand holds to identical copies within the same audience only. An
    // extra copy must not reintroduce a disputed fact through a partial hit.
    const now = Date.now()
    const rows = this.database().prepare(`
      WITH held(id) AS (
        SELECT m.id FROM memories p JOIN memories m ON p.target_memory_id = m.id
        WHERE m.status='active' AND (m.expires_at_ms IS NULL OR m.expires_at_ms > ?)
          AND p.status='pending' AND p.suggested_action IN ('update','merge','archive')
          AND (m.lesson_kind IS NULL OR p.source_conversation_id IS m.source_conversation_id)
          AND p.scope=m.scope AND p.scope_id IS m.scope_id AND p.dm_only=m.dm_only
          AND (p.previous_content IS NULL OR trim(p.previous_content)=trim(m.content))
          AND (p.expires_at_ms IS NULL OR p.expires_at_ms > ?)
          AND (p.suggested_action='archive' OR trim(p.content)<>trim(m.content))
        ${includeConflicts ? 'UNION ALL ' + conflictTargets : ''}
      )
      -- Keep blocked IDs first. Otherwise SQLite can compare every pair of
      -- visible rows in a scope even when there are no outstanding changes.
      SELECT DISTINCT visible.id FROM (
        SELECT id FROM held UNION ALL
        SELECT peer.memory_id FROM held h JOIN agreement_members a ON h.id=a.memory_id
          JOIN agreement_members peer ON a.topic=peer.topic UNION ALL
        SELECT p.id FROM memory_publications p JOIN held h ON p.source_id=h.id
      ) blocked CROSS JOIN memories m ON blocked.id=m.id
      CROSS JOIN memories visible ON visible.scope=m.scope AND visible.scope_id IS m.scope_id
        AND visible.dm_only=m.dm_only AND visible.content=m.content
        AND (m.scope <> 'bot' OR (CASE WHEN visible.lesson_kind IS NOT NULL THEN visible.source_conversation_id END)
          IS (CASE WHEN m.lesson_kind IS NOT NULL THEN m.source_conversation_id END))
      WHERE visible.id IN (SELECT value FROM json_each(?))
    `).all(now, now, ...(includeConflicts ? [now] : []), JSON.stringify(records.map(m => m.id))) as Array<{ id: string }>
    return new Set(rows.map(row => row.id))
  }

  private buildScopeFilter(options: MemoryAudience): { whereSql: string; params: Array<string | number> } {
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
    return {
      whereSql: `status = 'active' AND (expires_at_ms IS NULL OR expires_at_ms > ?) AND (${clauses.join(' OR ')})`
        + curated + session
        + (options.omitCommitments ? ' AND id NOT IN (SELECT memory_id FROM memory_commitments)' : '')
        + (options.localOnly ? ' AND ' + local : ''),
      params,
    }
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
      if (scope === 'bot') db.prepare('DELETE FROM memory_withdrawals WHERE bot=?').run(cleanId)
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

  /**
   * Scoped pinned memories (always queried independently of total memory count).
   */
  queryScopedPinned(options: MemoryAudience, limit = 20): MemoryRecord[] {
    const db = this.database()
    const { whereSql, params } = this.buildScopeFilter(options)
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
  queryScopedImportantPreferences(options: MemoryAudience, limit = 20): MemoryRecord[] {
    const db = this.database()
    const { whereSql, params } = this.buildScopeFilter(options)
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
  queryScopedRecent(options: MemoryAudience, limit = 40, ids?: string[]): MemoryRecord[] {
    const db = this.database()
    const { whereSql, params } = this.buildScopeFilter(options)
    const rows = db.prepare(`
      SELECT * FROM memories
      WHERE ${whereSql} AND pinned = 0
        ${ids ? 'AND id IN (SELECT value FROM json_each(?))' : ''}
      ORDER BY updated_at_ms DESC
      LIMIT ?
    `).all(...params, ...(ids ? [JSON.stringify(ids)] : []), limit) as unknown as MemoryRow[]
    return rows.map(rowToRecord)
  }

  /**
   * FTS5 ranks using every indexed document, including rows excluded by
   * WHERE. Populate a private in-memory corpus from the audience instead.
   * Roll back the scratch table even on error; never persist a second index.
   */
  queryScopedWords(options: MemoryAudience, words: string[], limit: number, distinct: boolean) {
    const db = this.database()
    const { whereSql, params } = this.buildScopeFilter(options)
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
  queryScopedLexicon(options: MemoryAudience) {
    const { whereSql, params } = this.buildScopeFilter(options)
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
  queryScopedMatches(
    options: MemoryAudience,
    terms: { shortTerms: string[]; longTerms: string[] },
    limit = 120,
    diversify = false,
  ): { records: MemoryRecord[]; ftsHitIds: Set<string> } {
    const db = this.database()
    const { whereSql, params } = this.buildScopeFilter(options)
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

  /** Raw index IDs only. Use queryScopedMatches for model-visible results. */
  matchFtsIds(terms: string[]): Set<string> {
    const longTerms = terms.filter(t => t.length >= 3)
    if (longTerms.length === 0) return new Set()
    const db = this.database()
    const out = new Set<string>()
    const stmt = db.prepare('SELECT id FROM memories_fts WHERE memories_fts MATCH ? LIMIT 200')
    for (const term of longTerms.slice(0, 16)) {
      try {
        const rows = stmt.all(escapeFts5Term(term)) as Array<{ id: string }>
        for (const r of rows) out.add(r.id)
      } catch {
        // Ignore malformed FTS queries
      }
    }
    return out
  }
}
