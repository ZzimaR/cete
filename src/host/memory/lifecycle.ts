import type { DatabaseSync } from 'node:sqlite'
import type { MemoryRecord } from '../../shared/types.ts'
import { CeteError } from '../errors.ts'

interface Retention {
  expiresAtMs?: number | null
  idleDays?: number | null
}

export const DAY_MS = 86_400_000

export function retention(input: Retention, now: number, previous?: MemoryRecord) {
  const days = input.idleDays === undefined ? previous?.idleDays : input.idleDays
  if (days != null && (!Number.isInteger(days) || days < 1 || days > 3650)) {
    throw new CeteError('Invalid memory idle period.', 'CETE_INVALID_ARGS')
  }
  if (days) {
    const expiresAtMs = input.idleDays === undefined ? previous?.expiresAtMs : now + days * DAY_MS
    return { idleDays: days, expiresAtMs }
  }
  const deadline = input.expiresAtMs === undefined && input.idleDays === undefined ? previous?.expiresAtMs : input.expiresAtMs
  if (deadline != null && (!Number.isFinite(deadline) || !Number.isFinite(new Date(deadline).getTime()))) {
    throw new CeteError('Invalid memory expiration date.', 'CETE_INVALID_ARGS')
  }
  return { idleDays: undefined, expiresAtMs: deadline == null ? undefined : Math.round(deadline) }
}

// Version text never appears in the FTS index or model-facing records. Triggers cover both
// the edit and approval transactions, including concurrent hosts using the same database.
export function installHistory(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS memory_history (
      seq INTEGER PRIMARY KEY, memory_id TEXT NOT NULL, content TEXT NOT NULL, replaced_at_ms INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_memory_history ON memory_history(memory_id, seq DESC);
    CREATE TRIGGER IF NOT EXISTS remember_edit AFTER UPDATE OF content ON memories
    WHEN OLD.status = 'active' AND OLD.content <> NEW.content
      AND OLD.scope = NEW.scope AND OLD.scope_id IS NEW.scope_id AND OLD.dm_only = NEW.dm_only
    BEGIN
      INSERT INTO memory_history(memory_id, content, replaced_at_ms)
        VALUES(OLD.id, OLD.content, NEW.updated_at_ms);
      DELETE FROM memory_history WHERE memory_id = OLD.id AND seq NOT IN
        (SELECT seq FROM memory_history WHERE memory_id = OLD.id ORDER BY seq DESC LIMIT 5);
    END;
    CREATE TRIGGER IF NOT EXISTS forget_versions AFTER DELETE ON memories
    BEGIN
      DELETE FROM memory_history WHERE memory_id = OLD.id;
      DELETE FROM memories WHERE target_memory_id = OLD.id AND status = 'pending';
    END;
    CREATE TRIGGER IF NOT EXISTS detach_versions AFTER UPDATE OF scope, scope_id, dm_only ON memories
    WHEN OLD.scope <> NEW.scope OR OLD.scope_id IS NOT NEW.scope_id OR OLD.dm_only <> NEW.dm_only
    BEGIN
      DELETE FROM memory_history WHERE memory_id = OLD.id;
    END;
  `)
}
