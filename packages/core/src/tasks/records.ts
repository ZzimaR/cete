import type {
  CollabTaskRecord, CollabTaskStatus, CollabTaskTerminationReason, InboxItemKind, InboxItemRecord, MessageRecord,
} from '@cete/contracts/types.ts'
import type { RecallEvidence } from '../memory/learning/evidence.ts'
import type { Notice } from '@cete/contracts/notice.ts'

// Only list projections and read windows are bounded. SQLite holds the original text.
export const PREVIEW = 800
export const PAGE = 6000

// Only a claimed reviewer may load the unpublished candidate, never a task list or status tool.
export interface ReviewSubmission extends RecallEvidence, Pick<MessageRecord, 'text' | 'durationMs' | 'modelUsed' | 'usage' | 'changes' | 'steps' | 'contextTrace' | 'reasoning'> {
  toolFree?: boolean
  proofs: string[]
}

export interface CreateCollabTaskInput extends Pick<CollabTaskRecord, 'kind' | 'studioPhase' | 'decision' | 'decisionFor' | 'noShell'> {
  requestMessageId?: string
  sessionId?: string
  wakeKey?: string
  parentTaskId?: string
  chainId?: string
  conversationId: string
  conversationName?: string
  requesterId: string
  requesterName: string
  ownerId: string
  ownerName: string
  objective: string
  mode?: 'sync' | 'async' | 'public'
  dependsOnTaskIds?: string[]
  notifyBotId?: string
  notifyBotName?: string
  hopCount?: number
  timeoutSec?: number
  runnerId?: string
  postResultToConversation?: boolean
  acceptance?: CollabTaskRecord['acceptance']
  verifierId?: string
  inspectOnly?: boolean
  leaseExpiresAtMs?: number
  initialStatus?: 'pending' | 'waiting'
}

export interface ListCollabTasksFilter {
  mode?: CollabTaskRecord['mode']
  publicOnly?: boolean
  sessionId?: string
  results?: boolean
  beforeResult?: string
  taskId?: string
  reviewsOnly?: boolean
  preview?: boolean | 'model'
  status?: CollabTaskStatus | 'active' | 'all'
  ownerId?: string
  conversationId?: string
  parentTaskId?: string
  chainId?: string
  limit?: number
}

export interface PushInboxInput {
  sessionId?: string
  recipientId?: string
  fromBotId?: string
  fromBotName?: string
  conversationId?: string
  conversationName?: string
  taskId?: string
  kind: InboxItemKind
  title: string
  body: string | Notice
}

export interface ListInboxFilter {
  preview?: boolean
  recipientId?: string
  unreadOnly?: boolean
  limit?: number
}

export interface TaskRow {
  task_kind: CollabTaskRecord['kind']
  studio_phase: CollabTaskRecord['studioPhase'] | null
  attempt: number
  needs_decision: CollabTaskRecord['needsDecision'] | null
  decision_for_json: string | null
  decision_question: string | null
  no_shell: number
  request_message_id: string | null
  session_id: string | null
  result_more?: number
  objective_more?: number
  id: string
  parent_task_id: string | null
  chain_id: string | null
  conversation_id: string
  conversation_name: string | null
  requester_id: string
  requester_name: string
  owner_id: string
  owner_name: string
  objective: string
  mode: string
  status: string
  depends_on_json: string | null
  notify_bot_id: string | null
  notify_bot_name: string | null
  hop_count: number | null
  timeout_sec: number | null
  termination_reason: string | null
  runner_id: string | null
  acceptance_json: string | null
  verifier_id: string | null
  inspect_only: number
  pause_reason: string | null
  review_phase: 'plan' | 'review' | null
  review_at_ms: number | null
  question_json: string | null
  answers_json: string | null
  checkpoint: string | null
  post_result: number
  lease_expires_at_ms: number | null
  result: string | null
  error: string | null
  created_at_ms: number
  started_at_ms: number | null
  completed_at_ms: number | null
  updated_at_ms: number
}

export interface InboxRow {
  session_id: string | null
  body_more?: number
  id: string
  recipient_id: string
  from_bot_id: string | null
  from_bot_name: string | null
  conversation_id: string | null
  conversation_name: string | null
  task_id: string | null
  kind: string
  title: string
  body: string
  body_notice_json: string | null
  read: number
  created_at_ms: number
}

export function taskPreview(limit: number, model = false) {
  const excerpt = (field: 'objective' | 'result', size: number) => {
    const column = model ? `model_text(${field})` : field
    return `substr(${column}, 1, ${size}) AS ${field}, substr(${field}, ${size + 1}, 1) != '' AS ${field}_more`
  }
  return `id, task_kind, studio_phase, attempt, needs_decision,
  ${model ? 'substr(model_text(decision_question),1,1200)' : 'decision_question'} AS decision_question, decision_for_json, no_shell, request_message_id, parent_task_id, chain_id, conversation_id, session_id, conversation_name, requester_id, requester_name,
  owner_id, owner_name, mode, status, depends_on_json, notify_bot_id, notify_bot_name, hop_count,
  timeout_sec, termination_reason, runner_id, acceptance_json, verifier_id, inspect_only,
  pause_reason, review_phase, review_at_ms, question_json, answers_json,
  post_result, lease_expires_at_ms, ${model ? 'model_text(error)' : 'error'} AS error, created_at_ms, started_at_ms,
  completed_at_ms, updated_at_ms,
  ${excerpt('objective', PREVIEW)}, ${excerpt('result', limit)}`
}
export const TASK_PREVIEW = taskPreview(PREVIEW)

export const INBOX_PREVIEW = `id, recipient_id, from_bot_id, from_bot_name, conversation_id, session_id, conversation_name, task_id, kind,
  title, read, created_at_ms,
  CASE WHEN length(body) <= ${PREVIEW} THEN body_notice_json END AS body_notice_json,
  substr(body, 1, ${PREVIEW}) AS body, substr(body, ${PREVIEW + 1}, 1) != '' AS body_more`

export function parseStringArray(raw: string | null | undefined): string[] | undefined {
  if (!raw) return undefined
  try {
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return undefined
    const items = parsed.map(x => String(x || '').trim()).filter(Boolean)
    return items.length > 0 ? items : undefined
  } catch {
    return undefined
  }
}

export function rowToTask(row: TaskRow): CollabTaskRecord {
  const dependsOnTaskIds = parseStringArray(row.depends_on_json)
  return {
    ...(row.objective_more ? { objectiveMore: true } : {}),
    ...(row.result_more ? { resultMore: true } : {}),
    id: row.id,
    ...(row.task_kind && { kind: row.task_kind }),
    ...(row.studio_phase && { studioPhase: row.studio_phase }),
    ...(row.attempt && { attempt: row.attempt }),
    ...(row.needs_decision && { needsDecision: row.needs_decision }),
    ...(row.decision_question && { decision: row.decision_question }),
    ...(row.decision_for_json && { decisionFor: JSON.parse(row.decision_for_json) }),
    ...(row.no_shell && { noShell: true }),
    ...(row.review_phase ? { reviewPhase: row.review_phase, reviewQueuedAtMs: row.review_at_ms! } : {}),
    ...(row.question_json ? { question: JSON.parse(row.question_json) } : {}),
    ...(row.answers_json ? { answers: JSON.parse(row.answers_json) } : {}),
    ...(row.parent_task_id ? { parentTaskId: row.parent_task_id } : {}),
    ...(row.acceptance_json ? { acceptance: JSON.parse(row.acceptance_json) } : {}),
    ...(row.verifier_id ? { verifierId: row.verifier_id } : {}),
    ...(row.inspect_only ? { inspectOnly: true } : {}),
    ...(row.post_result === 0 ? { postResultToConversation: false } : {}),
    ...(row.chain_id ? { chainId: row.chain_id } : {}),
    ...(row.request_message_id && { requestMessageId: row.request_message_id }),
    ...(row.session_id ? { sessionId: row.session_id } : {}),
    conversationId: row.conversation_id,
    ...(row.conversation_name ? { conversationName: row.conversation_name } : {}),
    requesterId: row.requester_id,
    requesterName: row.requester_name,
    ownerId: row.owner_id,
    ownerName: row.owner_name,
    objective: row.objective,
    mode: row.mode === 'public' ? 'public' : row.mode === 'sync' ? 'sync' : 'async',
    status: row.status as CollabTaskStatus,
    ...(row.status === 'paused' && (row.pause_reason === 'interrupted' || row.pause_reason === 'file_conflict' || row.pause_reason === 'verification')
      ? { pauseReason: row.pause_reason } : {}),
    ...(dependsOnTaskIds ? { dependsOnTaskIds } : {}),
    ...(row.notify_bot_id ? { notifyBotId: row.notify_bot_id } : {}),
    ...(row.notify_bot_name ? { notifyBotName: row.notify_bot_name } : {}),
    ...(typeof row.hop_count === 'number' && row.hop_count > 0 ? { hopCount: row.hop_count } : {}),
    ...(typeof row.timeout_sec === 'number' && row.timeout_sec > 0 ? { timeoutSec: row.timeout_sec } : {}),
    ...(row.termination_reason ? { terminationReason: row.termination_reason as CollabTaskTerminationReason } : {}),
    ...(row.runner_id ? { runnerId: row.runner_id } : {}),
    ...(typeof row.lease_expires_at_ms === 'number' && row.lease_expires_at_ms > 0 ? { leaseExpiresAtMs: row.lease_expires_at_ms } : {}),
    ...(row.result !== null ? { result: row.result } : {}),
    ...(row.error !== null ? { error: row.error } : {}),
    createdAtMs: row.created_at_ms,
    ...(row.started_at_ms !== null ? { startedAtMs: row.started_at_ms } : {}),
    ...(row.completed_at_ms !== null ? { completedAtMs: row.completed_at_ms } : {}),
    updatedAtMs: row.updated_at_ms,
  }
}

export function rowToInbox(row: InboxRow): InboxItemRecord {
  return {
    ...(row.body_more ? { bodyMore: true } : {}),
    id: row.id,
    recipientId: row.recipient_id,
    ...(row.from_bot_id ? { fromBotId: row.from_bot_id } : {}),
    ...(row.from_bot_name ? { fromBotName: row.from_bot_name } : {}),
    ...(row.session_id ? { sessionId: row.session_id } : {}),
    ...(row.conversation_id ? { conversationId: row.conversation_id } : {}),
    ...(row.conversation_name ? { conversationName: row.conversation_name } : {}),
    ...(row.task_id ? { taskId: row.task_id } : {}),
    kind: row.kind as InboxItemKind,
    title: row.title,
    body: row.body,
    ...(row.body_notice_json ? { bodyNotice: JSON.parse(row.body_notice_json) } : {}),
    read: row.read === 1,
    createdAtMs: row.created_at_ms,
  }
}
