import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import type { MemoryRecord, MemoryScope, MemoryStatus, MemorySuggestionAction, MemoryType } from '../../shared/types.ts'
import { CeteError } from '../errors.ts'

const MAX_MEMORY_CONTENT_CHARS = 4_000
const MAX_TAGS = 16

export interface CreateMemoryInput {
  scope: MemoryScope
  scopeId?: string
  type?: MemoryType
  content: string
  tags?: string[]
  sourceMessageId?: string
  sourceConversationId?: string
  importance?: number
  pinned?: boolean
  dmOnly?: boolean
  status?: MemoryStatus
  suggestedAction?: MemorySuggestionAction
  targetMemoryId?: string
  previousContent?: string
  expiresAtMs?: number
}

export interface ConfirmPendingInput {
  action: 'approve' | 'dismiss'
  scope?: MemoryScope
  scopeId?: string
  type?: MemoryType
  content?: string
  pinned?: boolean
}

export interface UpdateMemoryInput {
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
  scope?: MemoryScope
  scopeId?: string
  status?: MemoryStatus | 'all'
  type?: MemoryType
  sourceConversationId?: string
  query?: string
  limit?: number
}

interface MemoryRow {
  id: string
  scope: string
  scope_id: string | null
  type: string
  content: string
  tags_json: string | null
  source_message_id: string | null
  source_conversation_id: string | null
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
    scope: row.scope as MemoryScope,
    ...(row.scope_id ? { scopeId: row.scope_id } : {}),
    type: row.type as MemoryType,
    content: row.content,
    ...(tags.length > 0 ? { tags } : {}),
    ...(row.source_message_id ? { sourceMessageId: row.source_message_id } : {}),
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
    ...(row.expires_at_ms ? { expiresAtMs: row.expires_at_ms } : {}),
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

  constructor(private readonly dataDir: string) {}

  private filename(): string {
    return join(this.dataDir, 'memory.sqlite')
  }

  private database(): DatabaseSync {
    if (this.disposed) throw new CeteError('Memory service is disposed.', 'CETE_ABORTED')
    if (this.db) return this.db
    const sqlite = process.getBuiltinModule?.('node:sqlite') as typeof import('node:sqlite') | undefined
    if (!sqlite) throw new CeteError('Cete memory requires SQLite in the DSH runtime.', 'CETE_AGENT_UNAVAILABLE')
    mkdirSync(this.dataDir, { recursive: true })
    const db = new sqlite.DatabaseSync(this.filename())
    db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS memories (
        id TEXT PRIMARY KEY,
        scope TEXT NOT NULL,
        scope_id TEXT,
        type TEXT NOT NULL DEFAULT 'fact',
        content TEXT NOT NULL,
        tags_json TEXT,
        source_message_id TEXT,
        source_conversation_id TEXT,
        importance INTEGER NOT NULL DEFAULT 3,
        pinned INTEGER NOT NULL DEFAULT 0,
        dm_only INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'active',
        suggested_action TEXT,
        target_memory_id TEXT,
        previous_content TEXT,
        suggested_pinned INTEGER,
        created_at_ms INTEGER NOT NULL,
        updated_at_ms INTEGER NOT NULL,
        last_used_at_ms INTEGER,
        expires_at_ms INTEGER
      );
      CREATE INDEX IF NOT EXISTS idx_memories_scope_status ON memories(scope, scope_id, status);
      CREATE INDEX IF NOT EXISTS idx_memories_updated ON memories(updated_at_ms DESC);
      CREATE VIRTUAL TABLE IF NOT EXISTS memories_fts USING fts5(
        id UNINDEXED,
        content,
        tags,
        tokenize = 'trigram'
      );
    `)
    // Forward-compatible column migration for existing memory.sqlite files
    const cols = new Set(
      (db.prepare('PRAGMA table_info(memories)').all() as Array<{ name: string }>).map(c => c.name),
    )
    if (!cols.has('suggested_action')) db.exec('ALTER TABLE memories ADD COLUMN suggested_action TEXT')
    if (!cols.has('target_memory_id')) db.exec('ALTER TABLE memories ADD COLUMN target_memory_id TEXT')
    if (!cols.has('previous_content')) db.exec('ALTER TABLE memories ADD COLUMN previous_content TEXT')
    if (!cols.has('suggested_pinned')) db.exec('ALTER TABLE memories ADD COLUMN suggested_pinned INTEGER')
    this.db = db
    return db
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
    const scope = normalizeScope(input.scope)
    const scopeId = scope === 'user' ? undefined : String(input.scopeId ?? '').trim()
    if (scope !== 'user' && !scopeId) {
      throw new CeteError(`scopeId is required for memory scope "${scope}".`, 'CETE_INVALID_ARGS')
    }
    const content = String(input.content ?? '').trim()
    if (!content) throw new CeteError('Memory content is required.', 'CETE_INVALID_ARGS')
    if (content.length > MAX_MEMORY_CONTENT_CHARS) {
      throw new CeteError(`Memory content must be ${MAX_MEMORY_CONTENT_CHARS} characters or fewer.`, 'CETE_INVALID_ARGS')
    }

    const now = Date.now()
    const record: MemoryRecord = {
      id: `mem-${randomUUID().slice(0, 8)}`,
      scope,
      ...(scopeId ? { scopeId } : {}),
      type: normalizeType(input.type),
      content,
      tags: normalizeTags(input.tags),
      ...(input.sourceMessageId ? { sourceMessageId: String(input.sourceMessageId).trim() } : {}),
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
      ...(typeof input.expiresAtMs === 'number' && Number.isFinite(input.expiresAtMs) ? { expiresAtMs: Math.round(input.expiresAtMs) } : {}),
    }

    const db = this.database()
    db.exec('BEGIN IMMEDIATE')
    try {
      db.prepare(`
        INSERT INTO memories (
          id, scope, scope_id, type, content, tags_json,
          source_message_id, source_conversation_id,
          importance, pinned, dm_only, status,
          suggested_action, target_memory_id, previous_content, suggested_pinned,
          created_at_ms, updated_at_ms, last_used_at_ms, expires_at_ms
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        record.id,
        record.scope,
        record.scopeId ?? null,
        record.type,
        record.content,
        record.tags && record.tags.length > 0 ? JSON.stringify(record.tags) : null,
        record.sourceMessageId ?? null,
        record.sourceConversationId ?? null,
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
      )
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
        updatedAtMs: Date.now(),
        expiresAtMs: patch.expiresAtMs === null
          ? undefined
          : (typeof patch.expiresAtMs === 'number' && Number.isFinite(patch.expiresAtMs)
            ? Math.round(patch.expiresAtMs)
            : existing.expiresAtMs),
      }
      if (scope === 'user') delete updated.scopeId
      if (!updated.dmOnly) delete updated.dmOnly
      if (!updated.tags || updated.tags.length === 0) delete updated.tags

      const res = db.prepare(`
        UPDATE memories SET
          scope = ?, scope_id = ?, type = ?, content = ?, tags_json = ?,
          importance = ?, pinned = ?, dm_only = ?, status = ?,
          updated_at_ms = ?, expires_at_ms = ?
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
        return { alreadyHandled: true }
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

      const action = pending.suggestedAction ?? 'add'
      if (action === 'update' || action === 'merge' || action === 'archive') {
        const targetRow = pending.targetMemoryId
          ? (db.prepare('SELECT * FROM memories WHERE id = ?').get(pending.targetMemoryId) as unknown as MemoryRow | undefined)
          : undefined
        if (!targetRow) {
          db.exec('COMMIT')
          return { stale: true, reason: '目标记忆已不存在，建议已过期。请忽略此建议或手动新建记忆。' }
        }
        const target = rowToRecord(targetRow)
        if (target.status !== 'active') {
          db.exec('COMMIT')
          return {
            stale: true,
            applied: target,
            reason: '目标记忆已被归档，建议已过期。如需恢复请前往记忆中心查看已归档记录。',
          }
        }
        if (target.scope !== pending.scope || target.scopeId !== pending.scopeId || Boolean(target.dmOnly) !== Boolean(pending.dmOnly)) {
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
        const nextPinned = input.pinned !== undefined ? Boolean(input.pinned) : (pending.suggestedPinned ?? target.pinned)
        db.prepare(`
          UPDATE memories SET content = ?, type = ?, pinned = ?, updated_at_ms = ?
          WHERE id = ? AND status = 'active'
        `).run(nextContent, nextType, nextPinned ? 1 : 0, now, target.id)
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

  /**
   * Check whether an active or pending memory with identical or highly similar content already exists in the same scope.
   */
  hasSimilarPendingOrActive(scope: MemoryScope, scopeId: string | undefined, content: string): boolean {
    const normalize = (s: string) => s.replace(/[\s，。！？、；：“”‘’（）()\[\]【】,.!?;:'"-]+/g, '').toLowerCase()
    const bigrams = (s: string): Set<string> => {
      const set = new Set<string>()
      for (let i = 0; i < s.length - 1; i++) set.add(s.slice(i, i + 2))
      return set
    }
    const norm = normalize(content)
    if (!norm) return false
    const normGrams = bigrams(norm)
    const db = this.database()
    const rows = (scope === 'user'
      ? db.prepare(`SELECT content FROM memories WHERE scope = 'user' AND status IN ('active', 'pending') LIMIT 200`).all()
      : db.prepare(`SELECT content FROM memories WHERE scope = ? AND scope_id = ? AND status IN ('active', 'pending') LIMIT 200`).all(scope, scopeId ?? '')
    ) as Array<{ content: string }>
    return rows.some(r => {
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
  }

  remove(id: string): boolean {
    const cleanId = String(id ?? '').trim()
    if (!cleanId) return false
    const db = this.database()
    db.exec('BEGIN IMMEDIATE')
    try {
      db.prepare('DELETE FROM memories_fts WHERE id = ?').run(cleanId)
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
    const stmt = db.prepare('UPDATE memories SET last_used_at_ms = ? WHERE id = ?')
    db.exec('BEGIN IMMEDIATE')
    try {
      for (const id of ids) stmt.run(now, id)
      db.exec('COMMIT')
    } catch {
      try { db.exec('ROLLBACK') } catch {}
    }
  }

  counts(): { active: number; pending: number; archived: number } {
    const db = this.database()
    const rows = db.prepare('SELECT status, COUNT(*) AS cnt FROM memories GROUP BY status').all() as Array<{ status: string; cnt: number }>
    const out = { active: 0, pending: 0, archived: 0 }
    for (const r of rows) {
      if (r.status === 'active') out.active = Number(r.cnt)
      else if (r.status === 'pending') out.pending = Number(r.cnt)
      else if (r.status === 'archived') out.archived = Number(r.cnt)
    }
    return out
  }

  list(filter?: ListMemoryFilter): MemoryRecord[] {
    const db = this.database()
    const where: string[] = []
    const params: Array<string | number> = []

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
        SELECT * FROM memories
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
    return rows.map(rowToRecord)
  }

  private buildScopeFilter(options: {
    botId: string
    roomId?: string
    includeBotMemory: boolean
    nowMs?: number
  }): { whereSql: string; params: Array<string | number> } {
    const now = options.nowMs ?? Date.now()
    const clauses: string[] = [`scope = 'user'`]
    const params: Array<string | number> = [now]

    if (options.includeBotMemory) {
      if (options.roomId) {
        clauses.push(`(scope = 'bot' AND scope_id = ? AND dm_only = 0)`)
      } else {
        clauses.push(`(scope = 'bot' AND scope_id = ?)`)
      }
      params.push(options.botId)
    }
    if (options.roomId) {
      clauses.push(`(scope = 'room' AND scope_id = ?)`)
      params.push(options.roomId)
    }

    return {
      whereSql: `status = 'active' AND (expires_at_ms IS NULL OR expires_at_ms > ?) AND (${clauses.join(' OR ')})`,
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
      const ids = db.prepare(
        `SELECT id FROM memories WHERE scope = ? AND scope_id = ? AND status != 'archived'`,
      ).all(scope, cleanId) as Array<{ id: string }>
      if (ids.length === 0) {
        db.exec('COMMIT')
        return 0
      }
      const delFts = db.prepare('DELETE FROM memories_fts WHERE id = ?')
      for (const row of ids) delFts.run(row.id)
      const res = db.prepare(
        `UPDATE memories SET status = 'archived', updated_at_ms = ? WHERE scope = ? AND scope_id = ? AND status != 'archived'`,
      ).run(now, scope, cleanId)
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
  queryScopedPinned(options: {
    botId: string
    roomId?: string
    includeBotMemory: boolean
    nowMs?: number
  }, limit = 20): MemoryRecord[] {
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
  queryScopedImportantPreferences(options: {
    botId: string
    roomId?: string
    includeBotMemory: boolean
    nowMs?: number
  }, limit = 20): MemoryRecord[] {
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
   * Scoped recent non-pinned memories (used when query has no search terms).
   */
  queryScopedRecent(options: {
    botId: string
    roomId?: string
    includeBotMemory: boolean
    nowMs?: number
  }, limit = 40): MemoryRecord[] {
    const db = this.database()
    const { whereSql, params } = this.buildScopeFilter(options)
    const rows = db.prepare(`
      SELECT * FROM memories
      WHERE ${whereSql} AND pinned = 0
      ORDER BY updated_at_ms DESC
      LIMIT ?
    `).all(...params, limit) as unknown as MemoryRow[]
    return rows.map(rowToRecord)
  }

  /**
   * Scoped keyword & FTS5 trigram match across ALL active memories in allowed scopes
   * (no 400-row pre-cutoff, so old memories remain recallable even with thousands of records).
   */
  queryScopedMatches(
    options: {
      botId: string
      roomId?: string
      includeBotMemory: boolean
      nowMs?: number
    },
    terms: { shortTerms: string[]; longTerms: string[] },
    limit = 120,
  ): { records: MemoryRecord[]; ftsHitIds: Set<string> } {
    const db = this.database()
    const { whereSql, params } = this.buildScopeFilter(options)
    const ftsHitIds = this.matchFtsIds(terms.longTerms)

    const resultsById = new Map<string, MemoryRecord>()

    // 1. Always fetch FTS5 trigram matches first so high-specificity 3+ char hits are never crowded out by common 2-char words
    if (ftsHitIds.size > 0) {
      const ftsList = [...ftsHitIds].slice(0, 200)
      const ftsRows = db.prepare(`
        SELECT * FROM memories
        WHERE ${whereSql}
          AND pinned = 0
          AND id IN (${ftsList.map(() => '?').join(', ')})
        ORDER BY importance DESC, updated_at_ms DESC
        LIMIT ?
      `).all(...params, ...ftsList, limit) as unknown as MemoryRow[]
      for (const row of ftsRows) resultsById.set(row.id, rowToRecord(row))
    }

    // 2. Scoped substring match for short terms (1-2 CJK chars) and long terms fallback,
    //    ordered by hit count DESC so multi-term matches beat single common-word matches even across >400 records.
    const likeTerms = [...terms.shortTerms.slice(0, 12), ...terms.longTerms.slice(0, 8)]
    if (likeTerms.length > 0 && resultsById.size < limit) {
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
      const sql = `
        SELECT * FROM memories
        WHERE ${whereSql}
          AND pinned = 0
          AND (${matchClauses.join(' OR ')})
        ORDER BY (${scoreTerms.join(' + ')}) DESC, importance DESC, updated_at_ms DESC
        LIMIT ?
      `
      const rows = db.prepare(sql).all(...params, ...matchParams, ...scoreParams, limit) as unknown as MemoryRow[]
      for (const row of rows) {
        if (!resultsById.has(row.id)) resultsById.set(row.id, rowToRecord(row))
      }
    }

    return { records: [...resultsById.values()], ftsHitIds }
  }

  /**
   * FTS5 trigram match IDs for terms >= 3 characters.
   */
  matchFtsIds(terms: string[]): Set<string> {
    const longTerms = terms.filter(t => t.length >= 3)
    if (longTerms.length === 0) return new Set()
    const db = this.database()
    const out = new Set<string>()
    const stmt = db.prepare('SELECT id FROM memories_fts WHERE memories_fts MATCH ? LIMIT 200')
    for (const term of longTerms.slice(0, 12)) {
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
