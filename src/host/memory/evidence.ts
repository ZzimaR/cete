import type { DatabaseSync } from 'node:sqlite'
import type { CollabTaskRecord, MemoryRecord } from '../../shared/types.ts'
import { containsSecretPattern, isOneOff } from './extraction.ts'
import { DAY_MS } from './lifecycle.ts'

export type LessonRef = Pick<MemoryRecord, 'id' | 'updatedAtMs'>

// A shared, concrete detail is corroboration, not a claim of causation. Do not
// count the task wording itself or combine fragments across punctuation.
export function reviewSupport(task: CollabTaskRecord, guidance: string) {
  const acceptance = task.acceptance
  const reviewer = acceptance?.reviewer?.id
  const review = acceptance?.reviews?.[0]
  if (task.status !== 'completed' || !reviewer || reviewer === task.ownerId ||
      acceptance?.reviews?.length !== 1 || acceptance.reworks.length ||
      review?.outcome !== 'accepted' || !task.result ||
      containsSecretPattern(review.reason) || containsSecretPattern(task.result)) return

  const given = [task.objective, guidance, ...acceptance.criteria, ...(task.answers ?? []).map(a => a.answer)]
    .join('\n').toLowerCase()
  if (isOneOff(given) || isOneOff(review.reason)) return
  const result = task.result.toLowerCase()
  const anchors = new Set<string>()
  for (const match of review.reason.toLowerCase().matchAll(/(?=([\p{Script=Han}]{4}))|\b[a-z0-9_-]{6,}\b/gu)) {
    const value = match[1] ?? match[0]
    if (/[\p{L}\p{N}]/u.test(value) && !given.includes(value) && result.includes(value)) anchors.add(value)
  }
  if (!anchors.size) return
  const details = [...anchors]
  return (record: MemoryRecord) => {
    const text = record.content.toLowerCase()
    return !containsSecretPattern(text) && details.some(value => text.includes(value))
  }
}

// Keep only identifiers and timestamps. Evidence belongs to one uninterrupted
// version, including when the same text is restored after an expiry.
export function installEvidence(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS lesson_evidence (
      memory_id TEXT NOT NULL, task_id TEXT NOT NULL, observed_at_ms INTEGER NOT NULL,
      PRIMARY KEY(memory_id, task_id)
    );
    CREATE TRIGGER IF NOT EXISTS erase_evidence AFTER DELETE ON memories
    BEGIN
      DELETE FROM lesson_evidence WHERE memory_id = OLD.id;
    END;
    CREATE TRIGGER IF NOT EXISTS reset_evidence AFTER UPDATE ON memories
    WHEN OLD.content <> NEW.content OR OLD.status <> NEW.status OR OLD.scope <> NEW.scope
      OR OLD.scope_id IS NOT NEW.scope_id OR OLD.dm_only <> NEW.dm_only
      OR (OLD.expires_at_ms <= NEW.updated_at_ms AND OLD.expires_at_ms IS NOT NEW.expires_at_ms)
    BEGIN
      DELETE FROM lesson_evidence WHERE memory_id = OLD.id;
    END;
    CREATE TRIGGER IF NOT EXISTS bound_evidence AFTER INSERT ON lesson_evidence
    BEGIN
      DELETE FROM lesson_evidence WHERE memory_id = NEW.memory_id AND rowid IN (
        SELECT rowid FROM lesson_evidence WHERE memory_id = NEW.memory_id
        ORDER BY observed_at_ms DESC, rowid DESC LIMIT -1 OFFSET 32
      );
    END;
  `)
}

export function evidenceById(db: DatabaseSync, records: MemoryRecord[]) {
  const ids = records.filter(m => m.lessonKind && m.status === 'active').map(m => m.id)
  const events = new Map<string, number[]>()
  if (!ids.length) return events
  const rows = db.prepare('SELECT memory_id, observed_at_ms FROM lesson_evidence WHERE memory_id IN (SELECT value FROM json_each(?))')
    .all(JSON.stringify(ids)) as { memory_id: string; observed_at_ms: number }[]
  for (const row of rows) {
    const times = events.get(row.memory_id) ?? []
    times.push(row.observed_at_ms)
    events.set(row.memory_id, times)
  }
  return events
}

// Decay each observation independently. A fresh success cannot revive old votes.
// Diminishing returns, bounded by the weight of the importance dimension.
export function supportBonus(times: number[] | undefined, now: number) {
  if (!times) return 0
  const weight = times.reduce((sum, time) => sum + 2 ** (-Math.max(0, now - time) / (60 * DAY_MS)), 0)
  return 0.2 * weight / (1 + weight)
}
