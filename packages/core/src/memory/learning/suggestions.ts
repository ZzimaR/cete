import type { DatabaseSync } from 'node:sqlite'
import type { MemoryRecord, MemoryScope } from '@cete/contracts/types.ts'
import { canBelongToProject } from '@cete/contracts/projects.ts'
import { CeteError } from '../../errors.ts'
import { DAY_MS } from '../lifecycle.ts'
import { conflictTargets } from './organization.ts'
import { isPublished } from './publications.ts'
import {
  indexRecord, MAX_MEMORY_CONTENT_CHARS, normalizeScope, normalizeType, rowToRecord,
  type ConfirmPendingInput, type MemoryRow,
} from '../records.ts'

/**
 * Approve or dismiss a pending memory suggestion (supporting ADD / UPDATE / MERGE / ARCHIVE).
 * Executes check + mutation + cleanup inside ONE single `BEGIN IMMEDIATE` transaction:
 * - Guards `status === 'pending'` so an already-confirmed memory can never be deleted by a stale dismiss.
 * - For UPDATE / MERGE / ARCHIVE, verifies the target memory still exists, is still `active`,
 *   and matches `previousContent` (when recorded); if modified/archived/deleted, returns `{ stale: true }`
 *   without reactivating, overwriting, or falling back to ADD.
 */
export function confirmSuggestion(
  db: DatabaseSync,
  id: string,
  input: ConfirmPendingInput,
): { applied?: MemoryRecord; dismissed?: boolean; alreadyHandled?: boolean; stale?: boolean; reason?: string } {
  const cleanId = String(id ?? '').trim()
  if (!cleanId) throw new CeteError('Memory id is required.', 'CETE_INVALID_ARGS')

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
          target.scope !== pending.scope || target.scopeId !== pending.scopeId || Boolean(target.dmOnly) !== Boolean(pending.dmOnly) ||
          target.projectId !== pending.projectId) {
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
      indexRecord(db, updatedRecord)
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
    const moved = nextScope !== pending.scope || nextScopeId !== pending.scopeId
    const nextProject = input.projectId !== undefined ? input.projectId : moved ? null : pending.projectId
    const nextContent = (input.content !== undefined ? String(input.content) : pending.content).trim()
    if (!nextContent) throw new CeteError('Memory content cannot be empty.', 'CETE_INVALID_ARGS')
    if (nextContent.length > MAX_MEMORY_CONTENT_CHARS) {
      throw new CeteError(`Memory content must be ${MAX_MEMORY_CONTENT_CHARS} characters or fewer.`, 'CETE_INVALID_ARGS')
    }
    const nextType = input.type !== undefined ? normalizeType(input.type) : pending.type
    const nextPinned = input.pinned !== undefined ? Boolean(input.pinned) : pending.pinned

    db.prepare(`
      UPDATE memories SET
        scope = ?, scope_id = ?, project_id = ?, type = ?, content = ?, pinned = ?,
        status = 'active', suggested_action = NULL, target_memory_id = NULL, previous_content = NULL,
        updated_at_ms = ?
      WHERE id = ? AND status = 'pending'
    `).run(nextScope, nextScopeId ?? null, canBelongToProject({ scope: nextScope, dmOnly: pending.dmOnly }) ? nextProject ?? null : null, nextType, nextContent, nextPinned ? 1 : 0, now, pending.id)
    const promotedRow = db.prepare('SELECT * FROM memories WHERE id = ?').get(pending.id) as unknown as MemoryRow
    const promoted = rowToRecord(promotedRow)
    indexRecord(db, promoted)
    db.exec('COMMIT')
    return { applied: promoted }
  } catch (err) {
    try { db.exec('ROLLBACK') } catch {}
    throw err
  }
}

/** Compare new text with what the same audience already has saved or waiting. */
export function matchSaved(db: DatabaseSync, scope: MemoryScope, scopeId: string | undefined, content: string, lessonSource?: string, dmOnly = false, projectId?: string): 'same' | 'similar' | { id: string; content: string } | undefined {
  const normalize = (s: string) => s.replace(/[\s，。！？、；：“”‘’（）()\[\]【】,.!?;:'"-]+/g, '').toLowerCase()
  const bigrams = (s: string): Set<string> => {
    const set = new Set<string>()
    for (let i = 0; i < s.length - 1; i++) set.add(s.slice(i, i + 2))
    return set
  }
  const norm = normalize(content)
  if (!norm) return
  const normGrams = bigrams(norm)
  // Exact equality must not depend on the size or ordering of the fuzzy shortlist.
  const visible = `scope = ? AND scope_id IS ? AND status IN ('active','pending')
    AND dm_only = ? AND (expires_at_ms IS NULL OR expires_at_ms > ?)
    AND (lesson_kind IS NULL AND ? IS NULL OR source_conversation_id = ?)`
  const params = [scope, scopeId ?? null, Number(dmOnly), Date.now(), lessonSource ?? null, lessonSource ?? null]
  // The same words already count here when the whole scope has them. Only wording of the same project is compared further.
  if (db.prepare(`SELECT 1 FROM memories WHERE ${visible} AND (project_id IS NULL OR project_id = ?) AND content = ? LIMIT 1`)
    .get(...params, projectId ?? '', content.trim())) return 'same'
  if (lessonSource) return
  const rows = db.prepare(`SELECT id, content, status FROM memories WHERE ${visible} AND project_id IS ? LIMIT 200`)
    .all(...params, projectId ?? null) as Array<{ id: string; content: string; status: string }>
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

/** Only inspect already scoped candidates. Never return a proposal's contents to a model. */
export function pendingChangeIds(db: DatabaseSync, records: MemoryRecord[], includeConflicts = true): Set<string> {
  if (!records.length) return new Set()
  // Expand holds to identical copies within the same audience only. An
  // extra copy must not reintroduce a disputed fact through a partial hit.
  const now = Date.now()
  const rows = db.prepare(`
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
        AND visible.project_id IS m.project_id
        AND (m.dm_only=0 OR visible.source_session_id IS m.source_session_id)
      AND (m.scope <> 'bot' OR (CASE WHEN visible.lesson_kind IS NOT NULL THEN visible.source_conversation_id END)
        IS (CASE WHEN m.lesson_kind IS NOT NULL THEN m.source_conversation_id END))
    WHERE visible.id IN (SELECT value FROM json_each(?))
  `).all(now, now, ...(includeConflicts ? [now] : []), JSON.stringify(records.map(m => m.id))) as Array<{ id: string }>
  return new Set(rows.map(row => row.id))
}
