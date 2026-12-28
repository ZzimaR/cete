import type { DatabaseSync } from 'node:sqlite'
import type { MemoryRecord } from '@cete/contracts/types.ts'
import { CeteError } from '../errors.ts'

interface Retention {
  expiresAtMs?: number | null
  idleDays?: number | null
}

export const DAY_MS = 86_400_000

const relativeDays = new Map([['今天', 0], ['今晚', 0], ['明天', 1], ['明晚', 1], ['后天', 2]])

// A model selects a verbatim calendar expression, never a timestamp.
export function calendarDates(text: string) {
  return text.match(/(?<![\d年/-])(?:\d{4}\s*[年/-]\s*)?\d{1,2}\s*月\s*\d{1,2}\s*[日号]|(?<![\d/-])\d{4}[-/]\d{1,2}[-/]\d{1,2}(?!\d)|(?<![\d月/-])\d{1,2}\s*[日号]|今天|今晚|明天|明晚|(?<!大)后天/gu) ?? []
}

// Names often straddle word boundaries. Offer maximal common phrases,
// leaving their meaning and whether the task changed to the model.
export function commitmentSubjects(text: string, open: MemoryRecord[]) {
  const candidates = new Set<string>()
  if (!open.length) return []
  for (const [run] of text.matchAll(/[\p{L}\p{N}]{2,}/gu)) {
    for (let start = 0; start + 1 < run.length; start++) {
      let end = start + 2
      const matches = open.filter(m => m.content.includes(run.slice(start, end)))
      if (!matches.length) continue
      while (end < run.length && matches.some(m => m.content.includes(run.slice(start, end + 1)))) end++
      const phrase = run.slice(start, end)
      if (/\p{L}/u.test(phrase) && !calendarDates(phrase).length &&
          matches.filter(m => m.content.includes(phrase)).length === 1) candidates.add(phrase)
      start = end - 2
    }
  }
  return [...candidates]
}

// Use local midnights, including on daylight-saving transition days.
export function commitmentWindow(text: string, quote: string, timestamp: number) {
  if (!quote) return
  const compact = (v: string) => v.replace(/\s+/g, '')
  const days = calendarDates(quote)
  if (days.length !== 1 || !compact(text).includes(compact(quote))) return
  quote = compact(days[0]!)
  if (!calendarDates(text).some(day => compact(day) === quote)) return
  const date = new Date(timestamp)
  date.setHours(0, 0, 0, 0)
  const relative = relativeDays.get(quote)
  if (relative !== undefined) date.setDate(date.getDate() + relative)
  else {
    const parts = /^(?:(?:(\d{4})[年/-])?(\d{1,2})[月/-])?(\d{1,2})[日号]?$/.exec(quote)
    if (!parts) return
    const month = parts[2] ? Number(parts[2]) - 1 : date.getMonth()
    date.setFullYear(Number(parts[1] ?? date.getFullYear()), month, Number(parts[3]))
    if (date.getMonth() !== month || date.getDate() !== Number(parts[3])) return
  }
  const start = date.getTime()
  const end = date.setDate(date.getDate() + 1)
  if (end > timestamp && end > Date.now()) return { start, end }
}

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
    CREATE TABLE IF NOT EXISTS memory_commitments (
      memory_id TEXT PRIMARY KEY, starts INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS commitment_spans (
      owner TEXT NOT NULL, origin TEXT NOT NULL, pos INTEGER NOT NULL, size INTEGER NOT NULL,
      PRIMARY KEY(owner, origin, pos)
    );
    CREATE TRIGGER IF NOT EXISTS forget_commitment_spans AFTER DELETE ON memory_commitments BEGIN
      DELETE FROM commitment_spans WHERE owner=OLD.memory_id;
    END;
    CREATE TRIGGER IF NOT EXISTS forget_commitment_origin AFTER DELETE ON memories BEGIN
      DELETE FROM commitment_spans WHERE origin=OLD.id;
    END;
    CREATE TRIGGER IF NOT EXISTS detach_commitment_origin AFTER UPDATE ON memories
      WHEN OLD.status='archived' AND (NEW.status<>OLD.status OR NEW.content<>OLD.content
        OR NEW.scope<>OLD.scope OR NEW.scope_id IS NOT OLD.scope_id OR NEW.dm_only<>OLD.dm_only
        OR NEW.source_message_id IS NOT OLD.source_message_id) BEGIN
      DELETE FROM commitment_spans WHERE origin=OLD.id;
    END;
    CREATE TRIGGER IF NOT EXISTS detach_commitment AFTER UPDATE ON memories
      WHEN NEW.content <> OLD.content OR NEW.status <> OLD.status OR NEW.type <> OLD.type
        OR NEW.expires_at_ms IS NOT OLD.expires_at_ms OR NEW.scope_id IS NOT OLD.scope_id
        OR NEW.scope <> OLD.scope OR NEW.dm_only <> OLD.dm_only BEGIN
      DELETE FROM memory_commitments WHERE memory_id=OLD.id;
    END;
    CREATE TRIGGER IF NOT EXISTS remove_commitment AFTER DELETE ON memories BEGIN
      DELETE FROM memory_commitments WHERE memory_id=OLD.id;
    END;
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
