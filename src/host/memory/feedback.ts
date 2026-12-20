import { createHash } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { CollabTaskRecord, JudgmentRef, JudgmentSignal, MemoryRecord } from '../../shared/types.ts'
import { consolidationEvidence } from './evidence.ts'
import { containsSecretPattern } from './extraction.ts'
import { DAY_MS } from './lifecycle.ts'
import type { CeteMemoryService } from './service.ts'
import type { RecallMemoriesOptions } from './retrieval.ts'

const lifetime = 30 * DAY_MS

export function fingerprint(parts: unknown[]) {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex')
}

// Only identical business inputs can reuse a decision. The model never supplies
// an audience, a reference, a request key, or a feedback event.
export function requestKey(o: RecallMemoriesOptions, task: boolean) {
  const audience = fingerprint([o.roomId, o.botId, o.includeBotMemory, task, !!o.independentReview])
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
  learned: Map<string, JudgmentSignal>
  caution: Set<string>
}

export class JudgmentFeedback {
  private readonly database: () => DatabaseSync
  private readonly service: CeteMemoryService

  constructor(database: () => DatabaseSync, service: CeteMemoryService) {
    this.database = database
    this.service = service
  }

  private rows(records: MemoryRecord[]) {
    if (!records.length) return []
    return this.database().prepare(`SELECT memory_id, version, request_key, signal FROM judgment_feedback
      WHERE memory_id IN (SELECT value FROM json_each(?)) AND at_ms > ? ORDER BY at_ms DESC, rowid DESC`)
      .all(JSON.stringify(records.map(m => m.id)), Date.now() - lifetime) as Array<{
        memory_id: string; version: number; request_key: string; signal: JudgmentSignal
      }>
  }

  annotate(records: MemoryRecord[]) {
    const byId = new Map(records.map(m => [m.id, m]))
    for (const row of this.rows(records)) {
      const m = byId.get(row.memory_id)
      if (!m || m.updatedAtMs !== row.version) continue
      const counts = m.judgmentCounts ??= {}
      counts[row.signal] = (counts[row.signal] ?? 0) + 1
    }
  }

  decisions(records: MemoryRecord[], key: string): FeedbackHistory {
    const result = new Map<string, JudgmentSignal>()
    const caution = new Set<string>()
    const audience = key.split('.')[0] + '.'
    const versions = new Map(records.map(m => [m.id, m.updatedAtMs]))
    for (const row of this.rows(records)) {
      if (!row.request_key.startsWith(audience) || versions.get(row.memory_id) !== row.version) continue
      // Only risk transfers across phrasings. Never transfer a positive verdict or a user's opt-out.
      if (row.signal === 'misused' || row.signal === 'returned') caution.add(row.memory_id)
      if (row.request_key !== key) continue
      // Explicit corrections and conflicting evidence defeat positive history.
      const previous = result.get(row.memory_id)
      if (!previous || previous === 'accepted' || row.signal === 'quiet') result.set(row.memory_id, row.signal)
    }
    for (const id of caution) if (result.get(id) === 'accepted') result.delete(id)
    return { versions, learned: result, caution }
  }

  reset(id: string, version: number) {
    this.database().prepare('DELETE FROM judgment_feedback WHERE memory_id=? AND version=?').run(id, version)
  }

  record(ref: JudgmentRef, conversation: string, signal: JudgmentSignal, source: string, actor?: string) {
    const m = this.service.get(ref.id)
    if (!m || !feedbackEligible(m, conversation, actor) || m.updatedAtMs !== ref.updatedAtMs ||
        m.status !== 'active' || (m.expiresAtMs ?? Infinity) <= Date.now() ||
        this.service.pendingChangeIds([m]).size) return false
    const now = Date.now()
    return this.database().prepare(`INSERT OR IGNORE INTO judgment_feedback
      SELECT id,updated_at_ms,?,?,?,? FROM memories WHERE id=? AND updated_at_ms=? AND status='active'
      AND (expires_at_ms IS NULL OR expires_at_ms>?)`)
      .run(ref.key,signal,source,now,m.id,ref.updatedAtMs,now).changes === 1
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
      evidence.outcome === 'supported' ? 'accepted' : 'returned', task.id, actor)
  }
}
