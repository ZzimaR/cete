import type { DatabaseSync } from 'node:sqlite'
import type { MemoryRecord } from '@cete/contracts/types.ts'
import { CeteError } from '../../errors.ts'

// A release carries only user-authored text. The link lives outside model-visible
// records. Changes retire the old conclusion but never copy a new private value.
export function installPublications(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS memory_publications (
      id TEXT PRIMARY KEY, source_id TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS publication_source ON memory_publications(source_id);
    CREATE TRIGGER IF NOT EXISTS retire_publication AFTER UPDATE OF
      status, scope, scope_id, dm_only, type, content, expires_at_ms ON memories
    WHEN OLD.content <> NEW.content OR OLD.type <> NEW.type OR OLD.status <> NEW.status
      OR OLD.scope <> NEW.scope OR OLD.scope_id IS NOT NEW.scope_id OR OLD.dm_only <> NEW.dm_only
      OR (NEW.expires_at_ms IS NOT NULL AND (OLD.expires_at_ms IS NULL OR NEW.expires_at_ms < OLD.expires_at_ms))
    BEGIN
      UPDATE memories SET status='archived', updated_at_ms=max(updated_at_ms+1, NEW.updated_at_ms)
      WHERE status='active' AND id IN (SELECT id FROM memory_publications WHERE source_id=OLD.id);
    END;
    CREATE TRIGGER IF NOT EXISTS withdraw_publication AFTER DELETE ON memories
    BEGIN
      DELETE FROM memory_publications WHERE id=OLD.id;
      UPDATE memories SET status='archived', updated_at_ms=updated_at_ms+1
      WHERE status='active' AND id IN (SELECT id FROM memory_publications WHERE source_id=OLD.id);
    END;
  `)
}

export function isPublished(db: DatabaseSync, id: string): boolean {
  return !!db.prepare('SELECT 1 FROM memory_publications WHERE id=?').get(id)
}

// Called under the same write lock as the destination insert.
export function linkPublication(db: DatabaseSync, source: MemoryRecord, release: MemoryRecord) {
  if (source.scope === 'user' || source.scopeId === release.scopeId || isPublished(db, source.id)) {
    throw new CeteError('请选择一条原始记忆和另一个群聊。', 'CETE_INVALID_ARGS')
  }
  if (db.prepare(`SELECT 1 FROM memory_publications p JOIN memories m ON m.id=p.id
    WHERE p.source_id=? AND m.scope_id=? AND m.status='active'
      AND (m.expires_at_ms IS NULL OR m.expires_at_ms>?)`).get(source.id, release.scopeId!, Date.now())) {
    throw new CeteError('这个群已有共享结论。请先撤回旧结论。', 'CETE_INVALID_ARGS')
  }
  release.expiresAtMs = source.expiresAtMs
  db.prepare('INSERT INTO memory_publications(id, source_id) VALUES(?, ?)').run(release.id, source.id)
}

// Only the owner's management surface needs a list of destinations.
export function annotatePublications(db: DatabaseSync, records: MemoryRecord[]) {
  const index = new Map(records.map(m => [m.id, m]))
  const links = db.prepare(`WITH page AS (SELECT value FROM json_each(?))
    SELECT p.id, p.source_id, m.scope_id, m.status, m.expires_at_ms
    FROM memory_publications p JOIN memories m ON m.id=p.id
    WHERE p.id IN page OR p.source_id IN page`).all(JSON.stringify([...index.keys()])) as Array<{
      id: string; source_id: string; scope_id: string; status: string; expires_at_ms: number | null
    }>
  for (const row of links) {
    const release = index.get(row.id)
    if (release) release.published = true
    const source = index.get(row.source_id)
    if (source && row.status === 'active' && (row.expires_at_ms ?? Infinity) > Date.now()) {
      (source.publications ??= []).push({ id: row.id, roomId: row.scope_id })
    }
  }
}
