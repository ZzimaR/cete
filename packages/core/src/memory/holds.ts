import type { DatabaseSync } from 'node:sqlite'
import type { MemoryRecord } from '@cete/contracts/types.ts'
import { conflictTargets } from './organization.ts'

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
      AND (m.scope <> 'bot' OR (CASE WHEN visible.lesson_kind IS NOT NULL THEN visible.source_conversation_id END)
        IS (CASE WHEN m.lesson_kind IS NOT NULL THEN m.source_conversation_id END))
    WHERE visible.id IN (SELECT value FROM json_each(?))
  `).all(now, now, ...(includeConflicts ? [now] : []), JSON.stringify(records.map(m => m.id))) as Array<{ id: string }>
  return new Set(rows.map(row => row.id))
}
