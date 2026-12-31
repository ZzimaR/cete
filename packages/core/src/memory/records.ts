import type { DatabaseSync } from 'node:sqlite'
import type { MemoryRecord, MemoryScope, MemoryStatus, MemorySuggestionAction, MemoryType } from '@cete/contracts/types.ts'
import { CeteError } from '../errors.ts'

export const MAX_MEMORY_CONTENT_CHARS = 4_000
const MAX_TAGS = 16

export interface CreateMemoryInput {
  lessonKind?: MemoryRecord['lessonKind']
  lessonTaskId?: string
  scope: MemoryScope
  scopeId?: string
  projectId?: string | null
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
  projectId?: string | null
  type?: MemoryType
  content?: string
  pinned?: boolean
}

export interface UpdateMemoryInput {
  expectedUpdatedAtMs?: number
  idleDays?: number | null
  scope?: MemoryScope
  scopeId?: string
  projectId?: string | null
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
  /** One project exactly, or null for what no project owns. Use `audience` for what a conversation may read. */
  projectId?: string | null
  status?: MemoryStatus | 'all'
  type?: MemoryType
  sourceConversationId?: string
  sourceSessionId?: string
  lessonsOnly?: boolean
  query?: string
  limit?: number
}

export interface MemoryAudience {
  /** The project being worked on. Without one, only memory that counts everywhere is read. */
  projectId?: string
  /** For records already limited to one session, which never changes its project. */
  everyProject?: boolean
  privateSession?: string
  atlasSession?: string
  omitCommitments?: boolean
  excludedIds?: readonly string[]
  /** Background edits may target only records owned by this conversation. */
  localOnly?: boolean
  botId: string
  roomId?: string
  /** The original conversation follows a request across teammate consultations. */
  conversationId?: string
  includeBotMemory: boolean
  nowMs?: number
}

export interface MemoryRow {
  has_history?: number
  lesson_kind: MemoryRecord['lessonKind'] | null
  lesson_task_id: string | null
  id: string
  scope: string
  scope_id: string | null
  project_id: string | null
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

export function normalizeScope(raw: unknown): MemoryScope {
  if (raw === 'user' || raw === 'bot' || raw === 'room') return raw
  throw new CeteError(`Invalid memory scope "${String(raw)}"; expected "user", "bot", or "room".`, 'CETE_INVALID_ARGS')
}

export function normalizeType(raw: unknown): MemoryType {
  if (raw === 'preference' || raw === 'fact' || raw === 'decision' || raw === 'constraint' || raw === 'summary') {
    return raw
  }
  return 'fact'
}

export function normalizeStatus(raw: unknown): MemoryStatus {
  if (raw === 'pending' || raw === 'active' || raw === 'archived') return raw
  return 'active'
}

export function normalizeTags(raw?: string[]): string[] {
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

export function normalizeImportance(raw?: number): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 3
  return Math.min(Math.max(Math.round(raw), 1), 5)
}

export function rowToRecord(row: MemoryRow): MemoryRecord {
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
    ...(row.project_id ? { projectId: row.project_id } : {}),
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

export function escapeLikePattern(term: string): string {
  return term.replace(/[\\%_]/g, '\\$&')
}

/** Keep the trigram index in step with one saved record. Only active text is searchable. */
export function indexRecord(db: DatabaseSync, record: MemoryRecord): void {
  db.prepare('DELETE FROM memories_fts WHERE id = ?').run(record.id)
  if (record.status === 'active') {
    db.prepare('INSERT INTO memories_fts (id, content, tags) VALUES (?, ?, ?)').run(
      record.id,
      record.content,
      (record.tags ?? []).join(' '),
    )
  }
}
