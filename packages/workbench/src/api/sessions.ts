import type {
  CompactPayload,
  ConversationPayload,
  MessageDeletePayload,
  SessionChangePayload,
} from '@cete/contracts/requests.ts'
import type { ProjectNotes, ProjectNotesPayload, ProjectPayload, ProjectRecord } from '@cete/contracts/projects.ts'
import { cetePaths } from '@cete/contracts/route.ts'
import type { SessionListItem, SessionRecord } from '@cete/contracts/sessions/catalog.ts'
import type { HistorySearchHit, CompactionSummary, MessageRecord, PublicBotRecord } from '@cete/contracts/types.ts'
import { fetchJson } from './http.ts'

export const sessionsApi = {
  async listSessions(botId: string): Promise<SessionListItem[]> {
    return (await fetchJson<{ sessions: SessionListItem[] }>(`${cetePaths.sessions}?botId=` + encodeURIComponent(botId))).sessions
  },

  async listAllSessions(): Promise<SessionListItem[]> {
    return (await fetchJson<{ sessions: SessionListItem[] }>(`${cetePaths.sessions}?scope=all`)).sessions
  },

  async listProjects(change?: Exclude<ProjectPayload, { action: 'notes' }>, targetId?: string): Promise<ProjectRecord[]> {
    const path = targetId === undefined ? cetePaths.projects : `${cetePaths.projects}?targetId=${encodeURIComponent(targetId)}`
    return (await fetchJson<{ projects: ProjectRecord[] }>(path,
      change ? { method: 'POST', body: JSON.stringify(change) } : {})).projects
  },

  projectNotes(input: ProjectNotesPayload) {
    return fetchJson<ProjectNotes>(cetePaths.projects, {
      method: 'POST', body: JSON.stringify({ action: 'notes', ...input } satisfies ProjectPayload),
    })
  },

  async changeSession(input: SessionChangePayload): Promise<SessionRecord> {
    const result = await fetchJson<{ session: SessionRecord }>(cetePaths.sessions, {
      method: 'POST', body: JSON.stringify(input),
    })
    return result.session
  },

  async getMessages(botId: string, limit = 80, beforeSeq?: number, cursorId?: string, prefix?: string, sessionId?: string) {
    const params = new URLSearchParams({ botId, limit: String(limit) })
    if (sessionId !== undefined) params.set('sessionId', sessionId)
    if (prefix) params.set('prefix', prefix)
    if (cursorId) params.set('cursorId', cursorId)
    if (beforeSeq !== undefined) params.set('beforeSeq', String(beforeSeq))
    return fetchJson<{ ok: true; bot: PublicBotRecord; messages: MessageRecord[]; hasMore: boolean; prefix?: string;
      earlierUsage?: import('@cete/contracts/sessions/telemetry.ts').SessionUsage; reset?: boolean; compaction?: CompactionSummary | null }>(
      `${cetePaths.messages}?${params}`,
    )
  },

  async compactHistory(botId: string, keepRecent?: number, sessionId?: string): Promise<{ compaction: CompactionSummary | null; summarizedNow: number }> {
    const res = await fetchJson<{ ok: true; compaction: CompactionSummary | null; summarizedNow: number }>(cetePaths.compact, {
      method: 'POST',
      body: JSON.stringify({ botId, sessionId, keepRecent } satisfies CompactPayload),
    })
    return { compaction: res.compaction, summarizedNow: res.summarizedNow }
  },

  async clearMessages(botId: string, sessionId?: string): Promise<void> {
    await fetchJson<{ ok: true }>(cetePaths.messagesClear, {
      method: 'POST',
      body: JSON.stringify({ botId, sessionId } satisfies ConversationPayload),
    })
  },

  async deleteMessage(botId: string, messageId: string, truncateAfter = false, sessionId?: string): Promise<{ deletedCount: number; remaining: number }> {
    return fetchJson<{ ok: true; deletedCount: number; remaining: number }>(cetePaths.messagesDelete, {
      method: 'POST',
      body: JSON.stringify({ botId, messageId, truncateAfter, sessionId } satisfies MessageDeletePayload),
    })
  },

  async searchHistory(query: string, botId?: string, sessionId?: string): Promise<HistorySearchHit[]> {
    const params = new URLSearchParams({ q: query })
    if (botId) params.set('botId', botId)
    if (sessionId) params.set('sessionId', sessionId)
    const res = await fetchJson<{ hits: HistorySearchHit[] }>(cetePaths.historySearch + '?' + params)
    return res.hits
  },
}
