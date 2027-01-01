import { assess, type FeedbackEvent } from './reliability.ts'
import { createHash } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { CollabTaskRecord, JudgmentDecision, JudgmentRef, JudgmentSignal, MemoryRecord } from '@cete/contracts/types.ts'
import { consolidationEvidence } from './evidence.ts'
import { containsSecretPattern } from '@cete/contracts/secret-patterns.ts'
import { DAY_MS } from '../lifecycle.ts'
import type { CeteMemoryService } from '../service.ts'
import type { RecallMemoriesOptions } from '../recall/retrieval.ts'

const lifetime = 30 * DAY_MS

export function fingerprint(parts: unknown[]) {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex')
}

// Only identical business inputs can reuse a decision. The model never supplies
// an audience, a reference, a request key, or a feedback event.
export function requestKey(o: RecallMemoriesOptions, task: boolean) {
  const origin = o.roomId ?? (o.conversationId === o.botId ? undefined : o.conversationId)
  const audience = fingerprint([origin, o.botId, o.includeBotMemory, task, !!o.independentReview,
    ...(o.privateSession === undefined ? [] : [o.privateSession]), ...(o.projectId ? [{ project: o.projectId }] : [])])
  return audience + '.' + fingerprint([audience, !!o.inspectOnly, o.queryText, ...(o.additionalQueries ?? [])])
}

export function installFeedback(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS judgment_feedback (
      memory_id TEXT NOT NULL, version INTEGER NOT NULL, request_key TEXT NOT NULL,
      signal TEXT NOT NULL, source_id TEXT NOT NULL, at_ms INTEGER NOT NULL,
      PRIMARY KEY(memory_id,source_id)
    );
    CREATE INDEX IF NOT EXISTS by_judgment_version ON judgment_feedback(memory_id,version,at_ms);
    CREATE TRIGGER IF NOT EXISTS forget_judgments AFTER DELETE ON memories BEGIN
      DELETE FROM judgment_feedback WHERE memory_id=OLD.id;
    END;
    CREATE TRIGGER IF NOT EXISTS invalidate_judgments AFTER UPDATE OF updated_at_ms, status, content ON memories BEGIN
      DELETE FROM judgment_feedback WHERE memory_id=OLD.id;
    END;
    CREATE TRIGGER IF NOT EXISTS limit_judgments AFTER INSERT ON judgment_feedback BEGIN
      DELETE FROM judgment_feedback WHERE memory_id=NEW.memory_id AND rowid IN
        (SELECT rowid FROM judgment_feedback WHERE memory_id=NEW.memory_id ORDER BY at_ms DESC,rowid DESC LIMIT -1 OFFSET 32);
    END;
  `)
  if (!db.prepare('PRAGMA table_info(judgment_feedback)').all().some(c => c.name === 'reviewer_hash')) {
    db.exec('ALTER TABLE judgment_feedback ADD COLUMN reviewer_hash TEXT')
  }
}

// Portable role records and global preferences must never absorb local feedback.
export function feedbackEligible(m: MemoryRecord, conversation: string, actor?: string) {
  if (m.type === 'summary' || containsSecretPattern(m.content)) return false
  if (m.scope === 'room') return m.scopeId === conversation
  if (m.scope !== 'bot') return false
  if (m.dmOnly) return m.scopeId === conversation
  return !!actor && m.scopeId === actor && !!m.lessonKind && m.sourceConversationId === conversation
}

export type FeedbackHistory = {
  versions: Map<string, number>
  learned: Map<string, JudgmentDecision>
  caution: Set<string>
}

export class JudgmentFeedback {
  private readonly database: () => DatabaseSync
  private readonly service: CeteMemoryService

  constructor(database: () => DatabaseSync, service: CeteMemoryService) {
    this.database = database
    this.service = service
  }

  private groups(records: MemoryRecord[], now: number, currentTaskId?: string) {
    const groups = new Map<string, FeedbackEvent[]>()
    if (!records.length) return groups
    const versions = new Map(records.map(m => [m.id, m.updatedAtMs]))
    const rows = this.database().prepare(`SELECT * FROM judgment_feedback
      WHERE memory_id IN (SELECT value FROM json_each(?)) AND at_ms > ?`)
      .all(JSON.stringify([...versions.keys()]), now - lifetime) as unknown as FeedbackEvent[]
    for (const row of rows) {
      // A revision already gets its own review as live guidance. Counting the
      // same verdict as past experience would let a task train on itself.
      if (row.source_id === currentTaskId || versions.get(row.memory_id) !== row.version) continue
      const key = row.memory_id + ':' + row.request_key
      const group = groups.get(key)
      if (group) group.push(row)
      else groups.set(key, [row])
    }
    return groups
  }

  annotate(records: MemoryRecord[]) {
    const now = Date.now()
    const byId = new Map(records.map(m => [m.id, m]))
    for (const m of records) {
      delete m.judgmentCounts
      delete m.judgmentHealth
    }
    for (const group of this.groups(records, now).values()) {
      const m = byId.get(group[0]!.memory_id)!
      const counts = m.judgmentCounts ??= {}
      for (const { signal } of group) counts[signal] = (counts[signal] ?? 0) + 1
      const { health } = assess(group, now)
      if (health) {
        const summary = m.judgmentHealth ??= {}
        summary[health] = (summary[health] ?? 0) + 1
      }
    }
  }

  decisions(records: MemoryRecord[], key: string, currentTaskId?: string): FeedbackHistory {
    const now = Date.now()
    const learned = new Map<string, JudgmentDecision>()
    const caution = new Set<string>()
    const audience = key.split('.')[0] + '.'
    const versions = new Map(records.map(m => [m.id, m.updatedAtMs]))
    for (const group of this.groups(records, now, currentTaskId).values()) {
      const { request_key, memory_id } = group[0]!
      if (!request_key.startsWith(audience)) continue
      const outcome = assess(group, now)
      if (outcome.caution) caution.add(memory_id)
      if (request_key === key && outcome.decision) learned.set(memory_id, outcome.decision)
    }
    for (const id of caution) if (learned.get(id) === 'accepted') learned.delete(id)
    return { versions, learned, caution }
  }

  withdraw(ref: JudgmentRef, messageId: string) {
    return this.database().prepare(`DELETE FROM judgment_feedback WHERE memory_id=? AND version=?
      AND request_key=? AND source_id=? AND signal='misused'`)
      .run(ref.id, ref.updatedAtMs, ref.key, messageId).changes === 1
  }

  reset(id: string, version: number) {
    this.database().prepare('DELETE FROM judgment_feedback WHERE memory_id=? AND version=?').run(id, version)
  }

  record(ref: JudgmentRef, conversation: string, signal: JudgmentSignal, source: string, actor?: string, reviewer?: string) {
    const m = this.service.get(ref.id)
    if (!m || !feedbackEligible(m, conversation, actor) || m.updatedAtMs !== ref.updatedAtMs ||
        m.status !== 'active' || (m.expiresAtMs ?? Infinity) <= Date.now() ||
        this.service.pendingChangeIds([m]).size) return false
    const now = Date.now()
    const reviewerHash = reviewer ? fingerprint([conversation, reviewer]) : null
    return this.database().prepare(`INSERT OR IGNORE INTO judgment_feedback
      (memory_id, version, request_key, signal, source_id, at_ms, reviewer_hash)
      SELECT id,updated_at_ms,?,?,?,?,? FROM memories WHERE id=? AND updated_at_ms=? AND status='active'
      AND (expires_at_ms IS NULL OR expires_at_ms>?)
      AND NOT EXISTS (SELECT 1 FROM judgment_feedback WHERE memory_id=memories.id AND version=updated_at_ms
        AND request_key=? AND signal=? AND reviewer_hash=? AND at_ms>?)`)
      .run(ref.key, signal, source, now, reviewerHash, m.id, ref.updatedAtMs, now,
        ref.key, signal, reviewerHash, now - lifetime).changes === 1
  }

  review(task: CollabTaskRecord, guidance: string, refs: JudgmentRef[], allowRole = false) {
    const actor = allowRole ? task.ownerId : undefined
    const answer = task.answers?.length === 1 ? task.answers[0] : undefined
    const review = task.acceptance?.reviews?.[0]
    const result = task.result?.trim()
    if (answer && answer.memoryRef && result && task.status === 'completed' && !task.inspectOnly &&
        task.acceptance?.reviewer?.id && task.acceptance.reviewer.id !== task.ownerId &&
        review?.outcome === 'accepted' && task.acceptance.reviews?.length === 1 && !task.acceptance.reworks.length &&
        result.length <= 120 && /[\p{L}\p{N}]/u.test(result) && answer.answer.includes(result) &&
        review.reason.includes(result) && !containsSecretPattern(review.reason) &&
        !task.objective.includes(result) && !containsSecretPattern(answer.answer)) {
      this.record(answer.memoryRef, task.conversationId, 'needed', task.id, actor)
    }
    const evidence = consolidationEvidence(task, guidance)
    if (!evidence) return
    const matching = refs.filter(ref => {
      const m = this.service.get(ref.id)
      return m && m.updatedAtMs === ref.updatedAtMs && evidence.matches(m.content)
    })
    // An ambiguous attribution should not train several unrelated judgments.
    if (matching.length === 1) this.record(matching[0]!, task.conversationId,
      evidence.outcome === 'supported' ? 'accepted' : 'returned', task.id, actor, task.acceptance?.reviewer?.id)
  }
}
