import type { DatabaseSync } from 'node:sqlite'
import type { CollabTaskRecord, ReviewEntry, TaskAcceptance, TaskQuestion } from '@cete/contracts/types.ts'
import { CeteError } from '../errors.ts'
import type { RecallEvidence } from '../memory/learning/evidence.ts'
import { prepareDelivery, resultHeading, REVISION_CONTEXT } from './acceptance.ts'
import { queueTaskDelivery, type TaskMessage } from './delivery.ts'
import { rowToTask, TASK_PREVIEW, type ReviewSubmission, type TaskRow } from './records.ts'
import type { CeteTaskInboxService } from './service.ts'

// Append the decision in the same guarded write that pauses or reserves a retry.
const WITH_REVIEW = `CASE WHEN ? IS NULL THEN acceptance_json ELSE json_insert(
  json_insert(acceptance_json, '$.reviews', json('[]')), '$.reviews[#]', json(?)) END`

// Mask credentials before truncation. Only the author receives this checkpoint.
const DRAFT = `substr(model_text(json_extract(submission_json,'$.text')),1,${REVISION_CONTEXT})`

// Steering and rejection must fence a late reviewer and return the draft to the original worker.
const INVALIDATE_REVIEW = `
  status=CASE WHEN review_phase IS NOT NULL AND status='running' THEN 'pending' ELSE status END,
  runner_id=CASE WHEN review_phase IS NULL THEN runner_id END,
  lease_expires_at_ms=CASE WHEN review_phase IS NULL THEN lease_expires_at_ms END,
  checkpoint=CASE WHEN submission_json IS NULL THEN checkpoint ELSE ${DRAFT} END,
  review_phase=NULL, review_at_ms=NULL, submission_json=NULL`

/** Background runs. Every write checks the lease, so a worker that lost its claim changes nothing. */
export class TaskRuns {
  private readonly database: () => DatabaseSync
  private readonly tasks: CeteTaskInboxService

  constructor(database: () => DatabaseSync, tasks: CeteTaskInboxService) {
    this.database = database
    this.tasks = tasks
  }

  claim(id: string, runner: string, expires: number, phase?: CollabTaskRecord['reviewPhase'], expectedAttempt?: number) {
    const now = Date.now()
    // Read the resume context from the same revision that granted this lease.
    const row = this.database().prepare(`
      UPDATE collab_tasks SET status = 'running', runner_id = ?, lease_expires_at_ms = ?, attempt = attempt + 1,
        started_at_ms = COALESCE(started_at_ms, ?), updated_at_ms = ?, checkpoint = COALESCE(checkpoint, '')
      WHERE id = ? AND mode = 'async' AND status IN ('waiting', 'pending')
        AND review_phase IS ? AND attempt=coalesce(?,attempt)
        AND NOT EXISTS (
          SELECT 1 FROM json_each(collab_tasks.depends_on_json) d
          LEFT JOIN collab_tasks p ON p.id=d.value AND p.conversation_id=collab_tasks.conversation_id
            AND p.session_id IS collab_tasks.session_id
          WHERE p.status IS NOT 'completed')
      RETURNING *
    `).get(runner, expires, now, now, id, phase ?? null, expectedAttempt ?? null) as unknown as
      (TaskRow & { guidance: string; checkpoint: string; submission_json: string | null }) | undefined
    if (!row) return
    return {
      task: rowToTask(row), guidance: row.guidance, checkpoint: row.checkpoint,
      submission: row.submission_json ? JSON.parse(row.submission_json) as ReviewSubmission : undefined,
    }
  }

  nextPending(agentId: string): CollabTaskRecord | undefined {
    const row = this.database().prepare(`
      SELECT ${TASK_PREVIEW} FROM collab_tasks WHERE mode='async' AND status='pending'
        AND CASE WHEN review_phase IS NULL THEN owner_id ELSE json_extract(acceptance_json,'$.reviewer.id') END = ?
      ORDER BY COALESCE(review_at_ms,created_at_ms), rowid LIMIT 1
    `).get(agentId) as TaskRow | undefined
    return row && rowToTask(row)
  }

  // Release the current lease in the same write that makes the next stage runnable.
  queueReview(id: string, runner: string, guidance: string, submission?: ReviewSubmission): boolean {
    const now = Date.now()
    return this.database().prepare(`
      UPDATE collab_tasks SET status='pending', runner_id=NULL, lease_expires_at_ms=NULL,
        review_phase=?, review_at_ms=?, submission_json=?, updated_at_ms=?
      WHERE id=? AND status='running' AND runner_id=? AND guidance=? AND lease_expires_at_ms>?
        AND review_phase IS NULL AND json_extract(acceptance_json,'$.reviewer.id') IS NOT NULL
    `).run(submission ? 'review' : 'plan', now, submission ? JSON.stringify(submission) : null,
      now, id, runner, guidance, now).changes === 1
  }

  askUser(task: CollabTaskRecord, runner: string, guidance: string, input: Pick<TaskQuestion, 'question' | 'options' | 'memoryRef'>, checkpoint?: string) {
    this.tasks.transaction(() => {
      const now = Date.now()
      const notice = this.tasks.inbox.push({
        kind: 'task_question', taskId: task.id, conversationId: task.conversationId, conversationName: task.conversationName,
        fromBotId: task.ownerId, fromBotName: task.ownerName, title: task.ownerName + ' 等待你的答复', body: input.question,
      })
      const question: TaskQuestion = { ...input, id: notice.id, askedAtMs: now }
      const result = this.database().prepare(`
        UPDATE collab_tasks SET status='paused', runner_id=NULL, lease_expires_at_ms=NULL,
          question_json=?, checkpoint=COALESCE(?,checkpoint), updated_at_ms=?
        WHERE id=? AND mode='async' AND status='running' AND runner_id=? AND guidance=? AND lease_expires_at_ms>?
          AND review_phase IS NULL AND inspect_only=0 AND question_json IS NULL
      `).run(JSON.stringify(question), checkpoint ?? null, now, task.id, runner, guidance, now)
      if (!result.changes) throw new CeteError('任务状态或补充要求已变化，请重新核对。', 'CETE_INVALID_ARGS')
    })
  }

  answer(id: string, conversationId: string, questionId: string, answer: string): boolean {
    let answered = false
    this.tasks.transaction(() => {
      const db = this.database()
      const now = Date.now()
      answered = db.prepare(`
        UPDATE collab_tasks SET status='pending', question_json=NULL, updated_at_ms=?,
          answers_json=json_insert(COALESCE(answers_json,'[]'),'$[#]',json_set(question_json,'$.answer',?,'$.answeredAtMs',?))
        WHERE id=? AND conversation_id=? AND mode='async' AND status='paused' AND json_extract(question_json,'$.id')=?
      `).run(now, answer, now, id, conversationId, questionId).changes === 1
      if (answered) db.prepare('UPDATE inbox_items SET read=1 WHERE id=? AND task_id=?').run(questionId, id)
    })
    return answered
  }

  markReady(id: string) {
    this.database().prepare("UPDATE collab_tasks SET status='pending' WHERE id=? AND status='waiting'").run(id)
  }

  resume(id: string, reviewAtMs?: number): boolean {
    return this.database().prepare(`
      UPDATE collab_tasks SET status = 'pending', pause_reason = NULL, needs_decision = NULL, updated_at_ms = ?
      WHERE id = ? AND mode = 'async' AND status = 'paused' AND question_json IS NULL
        AND (? IS NULL OR (review_phase='review' AND review_at_ms=? AND submission_json IS NOT NULL))
    `).run(Date.now(), id, reviewAtMs ?? null, reviewAtMs ?? null).changes === 1
  }

  ownsLease(id: string, runner: string): boolean {
    return !!this.database().prepare(`
      SELECT 1 FROM collab_tasks WHERE id = ? AND runner_id = ? AND status = 'running'
        AND mode = 'async' AND lease_expires_at_ms > ?
    `).get(id, runner, Date.now())
  }

  renewLease(id: string, runnerId: string, leaseExpiresAtMs: number): boolean {
    const db = this.database()
    const now = Date.now()
    const res = db.prepare(`
      UPDATE collab_tasks
      SET lease_expires_at_ms = ?, updated_at_ms = ?
      WHERE id = ? AND runner_id = ? AND mode = 'async' AND status = 'running' AND lease_expires_at_ms > ?
    `).run(leaseExpiresAtMs, now, id, runnerId, now)
    return Number(res.changes ?? 0) > 0
  }

  // A plan is part of the task lease, never a proposal from the worker.
  saveReviewPlan(id: string, runner: string, guidance: string, acceptance: TaskAcceptance): boolean {
    return this.database().prepare(`
      UPDATE collab_tasks SET acceptance_json = ?, updated_at_ms = ?, status='pending', runner_id=NULL,
        lease_expires_at_ms=NULL, review_phase=NULL, review_at_ms=NULL
      WHERE id = ? AND runner_id = ? AND status = 'running' AND review_phase='plan' AND lease_expires_at_ms > ?
        AND guidance = ? AND json_extract(acceptance_json, '$.plan') IS NULL
        AND json_extract(acceptance_json, '$.checks') IS NULL
    `).run(JSON.stringify(acceptance), Date.now(), id, runner, Date.now(), guidance).changes === 1
  }

  saveCheckpoint(id: string, runner: string, checkpoint: string): boolean {
    return this.database().prepare(`
      UPDATE collab_tasks SET checkpoint = ?
      WHERE id = ? AND runner_id = ? AND status = 'running' AND review_phase IS NULL AND lease_expires_at_ms > ?
    `).run(checkpoint, id, runner, Date.now()).changes === 1
  }

  pause(id: string, runner: string | undefined, checkpoint?: string, reason?: CollabTaskRecord['pauseReason'], expectedGuidance?: string, review?: ReviewEntry,
    decision?: CollabTaskRecord['needsDecision']): boolean {
    const entry = review ? JSON.stringify(review) : null
    // Keep the sealed candidate during a manual pause or a lost verdict. A failed verification requires fresh evidence.
    const invalidate = reason && !review?.interrupted && !review?.missingEvidence ? 'review_phase=NULL, review_at_ms=NULL, submission_json=NULL,' : ''
    // When the revision budget is exhausted, retain the rejected text alongside
    // the feedback for a manual resume. Never reuse its proofs or a stale decision.
    const draft = reason === 'verification' && review?.source === 'reviewer' && !review.interrupted && !review.missingEvidence && !review.refreshDecisionIds
      ? ` || COALESCE(char(10) || '[Previous draft for reference only]' || char(10) || ${DRAFT}, '')` : ''
    return this.database().prepare(`
      UPDATE collab_tasks SET status = 'paused', runner_id = NULL, lease_expires_at_ms = NULL,
        acceptance_json = ${WITH_REVIEW}, ${invalidate}
        needs_decision = ?, pause_reason = ?, checkpoint = COALESCE(?, NULLIF(checkpoint, ''), '暂停前尚无进度记录。')${draft}, updated_at_ms = ?
      WHERE id = ? AND mode = 'async' AND (status = 'running' OR (status='pending' AND review_phase IS NOT NULL AND ? IS NULL)) AND runner_id IS ?
        AND (? IS NULL OR (guidance = ? AND lease_expires_at_ms > ?))
    `).run(entry, entry, decision ?? null,
      reason ?? null, checkpoint ?? null, Date.now(), id, reason ?? null, runner ?? null,
      expectedGuidance ?? null, expectedGuidance ?? null, Date.now()).changes === 1
  }

  // The decision and its new evidence edges have already been checked under the writer lock.
  resumeFromDecision(task: CollabTaskRecord, dependencies: string[], ready: boolean, note: string) {
    const now = Date.now()
    const result = this.database().prepare(`
      UPDATE collab_tasks SET status=?, depends_on_json=?, acceptance_json=?, hop_count=?, needs_decision=NULL, pause_reason=NULL,
        review_at_ms=CASE WHEN review_phase IS NOT NULL THEN ? END,
        checkpoint=coalesce(checkpoint,'') || ?, no_shell=1, updated_at_ms=?
      WHERE id=? AND status='paused' AND attempt=? AND needs_decision=? AND question_json IS NULL
    `).run(ready ? 'pending' : 'waiting', JSON.stringify(dependencies), JSON.stringify(task.acceptance) ?? null, task.hopCount ?? 0,
      now, note, now, task.id, task.attempt ?? 0, task.needsDecision ?? null)
    return result.changes === 1 ? this.tasks.getTask(task.id) : undefined
  }

  addGuidance(id: string, text: string): boolean {
    return this.database().prepare(`
      UPDATE collab_tasks SET guidance = guidance || ?, updated_at_ms = ?, needs_decision = NULL,
        pause_reason=CASE WHEN review_phase IS NULL THEN pause_reason END, ${INVALIDATE_REVIEW}
      WHERE id = ? AND mode = 'async' AND status IN ('pending','waiting','running','paused')
        AND length(guidance) + length(?) <= 24000
    `).run(text, Date.now(), id, text).changes === 1
  }

  // Keep the full instruction history for retries and resume. A lost claim returns undefined.
  guidance(id: string, runner: string): string | undefined {
    const row = this.database().prepare(`
      SELECT guidance FROM collab_tasks WHERE id = ? AND runner_id = ? AND status = 'running'
    `).get(id, runner) as { guidance: string } | undefined
    return row?.guidance
  }

  // Reserve the attempt before running it. A new host must never reset the budget.
  reserveRework(id: string, runner: string, guidance: string, reason: string, review?: ReviewEntry): CollabTaskRecord | undefined {
    const now = Date.now()
    const entry = review ? JSON.stringify(review) : null
    const row = this.database().prepare(`
      UPDATE collab_tasks SET updated_at_ms = ?, ${review?.refreshDecisionIds?.length ? `
        status='pending', runner_id=NULL, lease_expires_at_ms=NULL, inspect_only=1,
        review_phase=NULL, review_at_ms=NULL, submission_json=NULL, checkpoint=NULL` : INVALIDATE_REVIEW},
        acceptance_json = json_insert(${WITH_REVIEW}, '$.reworks[#]', json_object('atMs', ?, 'reason', ?))
      WHERE id = ? AND status = 'running' AND runner_id = ? AND guidance = ?
        AND lease_expires_at_ms > ? AND verifier_id IS NOT NULL
        AND json_array_length(acceptance_json, '$.reworks') < json_extract(acceptance_json, '$.maxReworks')
      RETURNING *
    `).get(now, entry, entry, now, reason, id, runner, guidance, now) as unknown as TaskRow | undefined
    return row && rowToTask(row)
  }

  finishVerified(task: CollabTaskRecord, runner: string, guidance: string, text: string,
    delivery: ReturnType<typeof prepareDelivery>, review?: ReviewEntry, refs?: RecallEvidence['decisionRefs'],
    message?: TaskMessage): CollabTaskRecord | undefined {
    let completed: CollabTaskRecord | undefined
    this.tasks.transaction(() => {
      completed = this.commitResult(task.id, runner, guidance, text, undefined, task.verifierId, refs)
      if (!completed) return
      if (delivery.payload) {
        this.database().prepare('INSERT INTO accepted_artifacts(task_id, payload) VALUES (?, ?)').run(task.id, delivery.payload)
      }
      if (completed.acceptance || delivery.payload || delivery.evidence) {
        const state = completed.acceptance ?? { criteria: [], maxReworks: 0, reworks: [] }
        if (review) state.reviews = [...(state.reviews ?? []), review]
        completed.acceptance = { ...state, evidence: delivery.evidence, manifest: delivery.manifest }
        this.database().prepare('UPDATE collab_tasks SET acceptance_json = ? WHERE id = ?')
          .run(JSON.stringify(completed.acceptance), task.id)
      }
      queueTaskDelivery(this.database(), completed, message)
    })
    return completed
  }

  finish(id: string, runner: string, guidance: string, text: string, failure?: 'timeout' | 'error',
    refs?: RecallEvidence['decisionRefs'], message?: TaskMessage) {
    const commit = () => this.commitResult(id, runner, guidance, text, failure, undefined, refs)
    if (!message) return commit()
    return this.tasks.transaction(() => {
      const task = commit()
      if (task) queueTaskDelivery(this.database(), task, message)
      return task
    })
  }

  private commitResult(id: string, runner: string, guidance: string, text: string, failure?: 'timeout' | 'error', verifiedBy?: string, refs?: RecallEvidence['decisionRefs']): CollabTaskRecord | undefined {
    const now = Date.now()
    // A concurrent instruction invalidates a successful result until the worker consumes it.
    const row = this.database().prepare(`
      UPDATE collab_tasks SET status = ?, termination_reason = ?, result = ?, error = ?,
        decision_refs_json = ?,
        completed_at_ms = ?, updated_at_ms = ?, lease_expires_at_ms = NULL, checkpoint = NULL,
        submission_json=NULL, review_phase=NULL, review_at_ms=NULL
      WHERE id = ? AND runner_id = ? AND status = 'running' AND lease_expires_at_ms > ?
        AND (? OR (guidance = ? AND verifier_id IS ?
          AND (json_extract(acceptance_json, '$.firstLineChoices') IS NULL
            OR ? IN (SELECT value FROM json_each(acceptance_json, '$.firstLineChoices')))))
      RETURNING *
    `).get(failure ? 'failed' : 'completed', failure ?? 'completed',
      failure ? null : text, failure ? text.slice(0, 2000) : null,
      refs?.length ? JSON.stringify([...new Map(refs.map(ref => [ref.id, ref])).values()]) : null,
      now, now, id, runner, now, failure ? 1 : 0, guidance, verifiedBy ?? null, resultHeading(text)) as unknown as TaskRow | undefined
    return row && rowToTask(row)
  }

  artifacts(taskId: string): Record<string, string> | undefined {
    const row = this.database().prepare(`
      SELECT payload, acceptance_json FROM accepted_artifacts
      JOIN collab_tasks ON collab_tasks.id = accepted_artifacts.task_id
      WHERE task_id = ? AND status = 'completed'
    `).get(taskId)
    if (!row) return undefined
    const artifacts = JSON.parse(String(row.payload))
    const expected = JSON.parse(String(row.acceptance_json)).manifest
    const actual = prepareDelivery({ ok: true, artifacts }).manifest
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      throw new CeteError('交付物校验失败，无法读取该版本。', 'CETE_RUN_FAILED')
    }
    return artifacts
  }
}
