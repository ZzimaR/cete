import { legacySessionId } from '@cete/contracts/sessions/catalog.ts'
import type { AttentionSnapshot, FailedConversation, PublicBotRecord } from '@cete/contracts/types.ts'
import { t } from '../../i18n/index.ts'
import type { BotStateFor } from './NeedMark.tsx'
import type { Conversation } from '../conversation/useRunStream.ts'
import type { useReadReceipts } from '../sessions/useReadReceipts.ts'
import type { WorkSession } from '../sessions/useWorkSessions.ts'
import { approvalSummary } from './ApprovalCard.tsx'
import { issueText } from './taskIssue.ts'

/** The sidebar, header and inbox must agree on what still needs a response. */
export function attentionIndicators({
  attention, runs, botById, selectedId, rows, showUnread, unread,
}: {
  attention: AttentionSnapshot
  runs: Conversation['runs']
  botById: ReadonlyMap<string, PublicBotRecord>
  selectedId: string
  rows: readonly WorkSession[]
  showUnread: boolean
  unread: ReturnType<typeof useReadReceipts>
}) {
  const isLegacy = (failure: { targetId: string; sessionId: string }) => failure.sessionId === legacySessionId(failure.targetId)
  const failureUnread = (failure: FailedConversation) => unread({
    id: isLegacy(failure) ? failure.targetId : failure.sessionId, lastMessageAtMs: failure.atMs, messageCount: 1,
  })
  const sessionUnread = (row: WorkSession) => !showUnread || row.draft || row.archivedAtMs !== undefined ? 0 :
    unread({ id: row.legacy ? row.targetId : row.id, lastMessageAtMs: row.lastAtMs, messageCount: row.messageCount,
      replyTimes: row.replyTimes, since: row.parentSessionId ? row.createdAtMs : undefined })
  const unseenFailures = attention.failures.filter(failure => botById.has(failure.targetId) && failureUnread(failure))
  const totals = new Map<string, number>()
  const legacy = new Set<string>()
  for (const row of rows) {
    if (row.legacy) legacy.add(row.targetId)
    if (!row.muted) totals.set(row.targetId, (totals.get(row.targetId) ?? 0) + sessionUnread(row))
  }
  const targetUnread = (bot: PublicBotRecord) => !showUnread ? 0 :
    (totals.get(bot.id) ?? 0) + (legacy.has(bot.id) ? 0 : unread(bot))
  const issues = attention.tasks.filter(issue => botById.get(issue.conversationId)?.kind === 'room')
  const hereApprovals = attention.approvals.filter(item => item.botId === selectedId || item.targetId === selectedId)
  const waitingCalls = new Set(attention.approvals.map(item => item.callId).filter((id): id is string => Boolean(id)))
  const waitingHere = (id?: string) => attention.approvals.some(item => item.targetId === selectedId && item.botId === id)

  const botStateFor: BotStateFor = id => {
    const approval = attention.approvals.find(item => item.botId === id || item.targetId === id)
    if (approval) return { state: 'waiting', label: approvalSummary(approval), need: 'approval' }
    for (const current of runs.values()) {
      const sender = current?.consultations?.get(id)
      if (sender) return { state: 'working', label: t("Handling a message from {name}…", { name: sender }) }
    }
    const speaking = [...runs.values()].flatMap(other => other?.speakers?.get(id) ?? [])
    const live = speaking.find(speaker => !speaker.waiting) ?? [...runs.values()].find(other => other?.targetId === id) ?? speaking[0]
    if (live) return { state: live.waiting ? 'waiting' : live.phase, label: live.label }
    if (attention.running.includes(id)) return { state: 'working', label: t("Working") }
    if (unseenFailures.some(failure => failure.targetId === id)) return { state: 'failed', label: t("Reply failed"), need: 'failed' }
    const issue = issues.find(item => item.conversationId === id)
    if (issue) return { state: 'waiting', label: issueText(issue), need: 'task' }
    // After it was seen, only the latest conversation keeps the mark. Older failures are history.
    const last = attention.failures.filter(failure => failure.targetId === id).sort((a, b) => b.atMs - a.atMs)[0]
    if (last && !rows.some(row => row.targetId === id && (row.lastAtMs ?? 0) > last.atMs)) return { state: 'failed', note: t("Last reply failed") }
    return { state: 'idle' }
  }

  return { issues, unseenFailures, hereApprovals, waitingCalls, waitingHere, botStateFor, sessionUnread, targetUnread }
}
