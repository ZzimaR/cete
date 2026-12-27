import { t } from './i18n.ts'
import type { ApprovalDecision, AttentionSnapshot, ChangeDetail } from '../shared/types.ts'
import type { SessionAccess, SessionListItem, SessionRecord } from '../shared/sessions/catalog.ts'
import type { Consolidation, Finding, MemorySource } from '../shared/consolidation.ts'
import type { TaskTextPage, HistorySearchHit, ScheduledRun, ScheduledTask, TeamDraft } from '../shared/types.ts'
import type {
  BotTeamActivityResult,
  CeteStatusSnapshot,
  CeteStreamEvent,
  DeliverySnapshot,
  CollabTaskRecord,
  CollabTaskStatus,
  CompactionSummary,
  InboxItemRecord,
  MessageRecord,
  MemoryRecord,
  MemoryScope,
  MemoryStatus,
  MemoryType,
  PublicAttachment,
  PublicBotRecord,
  RoleMemoryConfig,
  RoomMode,
  SkillBinding,
  SkillInput,
  SkillRecord,
  SkillSource,
  WorkspaceFilesSnapshot,
} from '../shared/types.ts'

export interface SkillSavePayload {
  id?: string
  name: string
  description?: string
  instructions: string
  triggers?: string[]
  tags?: string[]
  inputs?: SkillInput[]
  outputFormat?: string
  validation?: string[]
  requiredTools?: string[]
  source?: SkillSource
}

export interface SkillDraftPayload {
  name: string
  description: string
  triggers: string[]
  tags: string[]
  instructions: string
  inputs: SkillInput[]
  outputFormat: string
  validation: string[]
}

export interface MemorySavePayload {
  idleDays?: number | null
  expectedUpdatedAtMs?: number
  id?: string
  scope: MemoryScope
  scopeId?: string
  type?: MemoryType
  content: string
  tags?: string[]
  sourceMessageId?: string
  sourceConversationId?: string
  sourceSessionId?: string
  importance?: number
  pinned?: boolean
  dmOnly?: boolean
  status?: MemoryStatus
  expiresAtMs?: number | null
}

export interface BotSavePayload {
  id?: string
  name: string
  kind?: 'bot' | 'room'
  mode?: 'chat' | 'agent'
  description?: string
  systemPrompt?: string
  avatarColor?: string
  avatarEmoji?: string
  avatarPreset?: string
  /** A new photo as base64. */
  avatarPhoto?: string
  modelConfig?: {
    source?: 'dsh' | 'custom'
    provider?: string
    model?: string
    baseUrl?: string
    apiKeyEnv?: string
    apiKey?: string
    clearApiKey?: boolean
    temperature?: number
    maxTokens?: number
    reasoningEffort?: string
  }
  memberIds?: string[]
  skillIds?: string[]
  skillBindings?: SkillBinding[]
  deniedTools?: string[]
  permissionPreset?: PublicBotRecord['permissionPreset'] | null
  roleMemory?: Partial<RoleMemoryConfig>
  channelMemory?: string
  useRoleMemory?: boolean
  roomMode?: RoomMode
  maxTurns?: number
  cwd?: string
  extraCwds?: string[]
  workspaceWriteCwds?: string[]
  timeoutSec?: number | null
  canManageBots?: boolean
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'same-origin',
    ...init,
    headers: {
      ...(init?.body && !(init.body instanceof FormData) ? { 'content-type': 'application/json' } : {}),
      ...(init?.headers || {}),
    },
  })
  const text = await res.text()
  let parsed: unknown = null
  try {
    parsed = text ? JSON.parse(text) : null
  } catch {
    throw new Error(`Invalid response from ${url} (HTTP ${res.status})`)
  }
  if (!res.ok) {
    const errObj = parsed as { error?: string; code?: string } | null
    throw new Error((errObj?.error && t(errObj.error)) || `Request failed (HTTP ${res.status})`, { cause: errObj?.code })
  }
  return parsed as T
}

export const ceteApi = {
  usage(range: import('../shared/usage.ts').Range, change?: import('../shared/usage.ts').UsageChange) {
    return fetchJson<import('../shared/usage.ts').UsageReport>('/api/cete/usage?range=' + range,
      change ? { method: 'POST', body: JSON.stringify(change) } : undefined)
  },

  getStatus(): Promise<CeteStatusSnapshot> {
    return fetchJson<CeteStatusSnapshot>('/api/cete/status')
  },

  attention() {
    return fetchJson<AttentionSnapshot>('/api/cete/attention')
  },

  decideApproval(id: string, decision: ApprovalDecision) {
    return fetchJson<AttentionSnapshot>('/api/cete/attention', { method: 'POST', body: JSON.stringify({ id, decision }) })
  },

  async measureWorkspaces() {
    const res = await fetchJson<{ workspaces: { path: string; files: number; bytes: number; partial: boolean } }>('/api/cete/storage-cleanup')
    return res.workspaces
  },

  async listBots(): Promise<PublicBotRecord[]> {
    const res = await fetchJson<{ ok: true; bots: PublicBotRecord[] }>('/api/cete/bots')
    return res.bots
  },

  openStarter(id: import('../shared/starters.ts').StarterId) {
    return fetchJson<{ id: string; members: { id: string; name?: string }[] }>('/api/cete/starters', {
      method: 'POST', body: JSON.stringify({ id }),
    })
  },

  async saveBot(payload: BotSavePayload): Promise<PublicBotRecord> {
    const res = await fetchJson<{ ok: true; bot: PublicBotRecord }>('/api/cete/bots-save', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
    return res.bot
  },

  async testCustomModel(payload: {
    botId?: string
    baseUrl: string
    apiKey?: string
    apiKeyEnv?: string
    model?: string
  }): Promise<{ status: 'listed' | 'unlisted' | 'unsupported'; models?: string[] }> {
    return fetchJson<{ ok: true; status: 'listed' | 'unlisted' | 'unsupported'; models?: string[] }>('/api/cete/custom-model-test', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  async listWorkspaceFiles(botId: string, signal?: AbortSignal, previewOnly = false, sessionId?: string, subpath?: string): Promise<WorkspaceFilesSnapshot> {
    return fetchJson<{ ok: true } & WorkspaceFilesSnapshot>(`/api/cete/workspace-files?botId=${encodeURIComponent(botId)}${previewOnly ? '&preview=1' : ''}${sessionId ? '&sessionId=' + encodeURIComponent(sessionId) : ''}${subpath ? '&subpath=' + encodeURIComponent(subpath) : ''}`, { signal })
  },

  async deleteBot(id: string, deleteWorkspace = false): Promise<{ workspaceRemoved?: boolean }> {
    return fetchJson<{ ok: true; deletedId: string; workspaceRemoved?: boolean }>('/api/cete/bots-delete', {
      method: 'POST',
      body: JSON.stringify({ id, deleteWorkspace }),
    })
  },

  async cleanupStorage(options: {
    clearHistory?: boolean
    clearAttachments?: boolean
    clearWorkspaces?: boolean
  }): Promise<{ historyCleared: number; attachmentsCleared: number; workspacesCleared: number }> {
    return fetchJson<{ ok: true; historyCleared: number; attachmentsCleared: number; workspacesCleared: number }>('/api/cete/storage-cleanup', {
      method: 'POST',
      body: JSON.stringify(options),
    })
  },

  async listSkills(): Promise<SkillRecord[]> {
    const res = await fetchJson<{ ok: true; skills: SkillRecord[] }>('/api/cete/skills')
    return res.skills
  },

  async saveSkill(payload: SkillSavePayload): Promise<SkillRecord> {
    const res = await fetchJson<{ ok: true; skill: SkillRecord }>('/api/cete/skills-save', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
    return res.skill
  },

  async deleteSkill(id: string): Promise<void> {
    await fetchJson<{ ok: true }>('/api/cete/skills-delete', {
      method: 'POST',
      body: JSON.stringify({ id }),
    })
  },

  async listSessions(botId: string): Promise<SessionListItem[]> {
    return (await fetchJson<{ sessions: SessionListItem[] }>('/api/cete/sessions?botId=' + encodeURIComponent(botId))).sessions
  },
  async listAllSessions(): Promise<SessionListItem[]> {
    return (await fetchJson<{ sessions: SessionListItem[] }>('/api/cete/sessions?scope=all')).sessions
  },

  changeDetail(botId: string, sessionId: string | undefined, message: string, change: string, action?: 'undo' | 'redo') {
    const params = new URLSearchParams({ botId, message, change })
    if (sessionId) params.set('sessionId', sessionId)
    return fetchJson<ChangeDetail>('/api/cete/changes?' + params, action
      ? { method: 'POST', body: JSON.stringify({ action, confirm: change }) } : {})
  },

  recentProjects(cwd?: string, remove = false) {
    return fetchJson<{ paths: string[] }>('/api/cete/projects', cwd
      ? { method: 'POST', body: JSON.stringify({ cwd, remove }) } : {})
  },

  projectNotes(botId: string, sessionId: string, notes?: string, expected?: string) {
    return fetchJson<{ notes: string }>('/api/cete/sessions', {
      method: 'POST', body: JSON.stringify({ botId, sessionId, action: 'notes', notes, expected }),
    })
  },

  async changeSession(input: { botId: string } & SessionAccess & (
    | { action: 'configure'; sessionId: string }
    | { action: 'create'; title: string; contextMode: 'standard' | 'clean'; clientRequestId: string; reasoningEffort?: string }
    | { action: 'effort'; sessionId: string; reasoningEffort: string }
    | { action: 'rename'; sessionId: string; title: string }
    | { action: 'branch'; sessionId: string; messageId: string; title: string; clientRequestId: string }
    | { action: 'archive' | 'restore'; sessionId: string }
  )): Promise<SessionRecord> {
    const result = await fetchJson<{ session: SessionRecord }>('/api/cete/sessions', {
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
      earlierUsage?: import('../shared/sessions/telemetry.ts').SessionUsage; reset?: boolean; compaction?: CompactionSummary | null }>(
      `/api/cete/messages?${params}`,
    )
  },

  async compactHistory(botId: string, keepRecent?: number, sessionId?: string): Promise<{ compaction: CompactionSummary | null; summarizedNow: number }> {
    const res = await fetchJson<{ ok: true; compaction: CompactionSummary | null; summarizedNow: number }>('/api/cete/compact', {
      method: 'POST',
      body: JSON.stringify({ botId, sessionId, ...(keepRecent !== undefined ? { keepRecent } : {}) }),
    })
    return { compaction: res.compaction, summarizedNow: res.summarizedNow }
  },

  async getBotTeamActivity(botId: string, limit = 50): Promise<BotTeamActivityResult> {
    const res = await fetchJson<{ ok: true } & BotTeamActivityResult>(
      `/api/cete/bot-team-activity?botId=${encodeURIComponent(botId)}&limit=${limit}`,
    )
    return {
      bot: res.bot,
      items: res.items,
      total: res.total,
      hasMore: res.hasMore,
    }
  },

  async clearMessages(botId: string, sessionId?: string): Promise<void> {
    await fetchJson<{ ok: true }>('/api/cete/messages-clear', {
      method: 'POST',
      body: JSON.stringify({ botId, sessionId }),
    })
  },

  async deleteMessage(botId: string, messageId: string, truncateAfter = false, sessionId?: string): Promise<{ deletedCount: number; remaining: number }> {
    return fetchJson<{ ok: true; deletedCount: number; remaining: number }>('/api/cete/messages-delete', {
      method: 'POST',
      body: JSON.stringify({ botId, messageId, truncateAfter, sessionId }),
    })
  },

  async cancelRun(runId: string): Promise<void> {
    await fetchJson<{ ok: true }>('/api/cete/cancel', {
      method: 'POST',
      body: JSON.stringify({ runId }),
    })
  },

  async uploadFile(file: File): Promise<PublicAttachment> {
    const form = new FormData()
    form.append('file', file, file.name)
    const res = await fetchJson<{ ok: true; attachment: PublicAttachment }>('/api/cete/attachment-upload', {
      method: 'POST',
      body: form,
    })
    return res.attachment
  },

  async searchHistory(query: string, botId?: string, sessionId?: string): Promise<HistorySearchHit[]> {
    const params = new URLSearchParams({ q: query })
    if (botId) params.set('botId', botId)
    if (sessionId) params.set('sessionId', sessionId)
    const res = await fetchJson<{ hits: HistorySearchHit[] }>('/api/cete/history-search?' + params)
    return res.hits
  },

  async draftTeam(prompt: string, singleRole: boolean, signal: AbortSignal): Promise<TeamDraft> {
    const res = await fetchJson<{ draft: TeamDraft }>('/api/cete/team-draft', {
      method: 'POST', body: JSON.stringify({ prompt, singleRole }), signal,
    })
    return res.draft
  },

  async saveTeamDraft(draft: TeamDraft): Promise<PublicBotRecord[]> {
    const res = await fetchJson<{ bots: PublicBotRecord[] }>('/api/cete/team-draft-save', {
      method: 'POST', body: JSON.stringify(draft),
    })
    return res.bots
  },

  async listHostTools(botId?: string): Promise<Array<{ name: string; description: string; source?: 'global' | 'preset'; denied?: boolean }>> {
    const qs = botId ? `?botId=${encodeURIComponent(botId)}` : ''
    const res = await fetchJson<{ tools: Array<{ name: string; description: string; source?: 'global' | 'preset'; denied?: boolean }> }>(`/api/cete/host-tools${qs}`)
    return res.tools
  },

  async schedules(input?: { action: 'save' | 'remove' | 'run'; id?: string; task?: Omit<ScheduledTask, 'id' | 'nextAtMs'> & { id?: string } }) {
    return fetchJson<{ tasks: ScheduledTask[]; runs: ScheduledRun[] }>('/api/cete/schedules',
      input ? { method: 'POST', body: JSON.stringify(input) } : undefined,
    )
  },

  async memoryFeedback(input: { action: 'reset'; id: string; version: number } |
      { action: 'misused' | 'withdraw'; sessionId?: string; id: string; conversationId: string; messageId: string }) {
    await fetchJson('/api/cete/memory-feedback', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input),
    })
  },

  async memoryHistory(id: string) {
    return fetchJson<{ history: Array<{ content: string; replacedAtMs: number }> }>(
      '/api/cete/memories-history?id=' + encodeURIComponent(id),
    )
  },

  async listMemories(filter?: {
    availability?: 'current' | 'expired'
    lessonsOnly?: boolean
    scope?: MemoryScope
    scopeId?: string
    status?: MemoryStatus | 'all'
    type?: MemoryType
    sourceConversationId?: string
    sourceSessionId?: string
    query?: string
    limit?: number
  }): Promise<{ memories: MemoryRecord[]; consolidations?: Consolidation[]; findings?: Finding[]; counts: { active: number; pending: number; archived: number; expired?: number }; extracting?: boolean }> {
    const qs = new URLSearchParams()
    if (filter?.scope) qs.set('scope', filter.scope)
    if (filter?.scopeId) qs.set('scopeId', filter.scopeId)
    if (filter?.status) qs.set('status', filter.status)
    if (filter?.type) qs.set('type', filter.type)
    if (filter?.availability) qs.set('availability', filter.availability)
    if (filter?.lessonsOnly) qs.set('lessonsOnly', '1')
    if (filter?.sourceConversationId) qs.set('sourceConversationId', filter.sourceConversationId)
    if (filter?.sourceSessionId) qs.set('sourceSessionId', filter.sourceSessionId)
    if (filter?.query) qs.set('query', filter.query)
    if (filter?.limit) qs.set('limit', String(filter.limit))
    const queryStr = qs.toString()
    return fetchJson<{ memories: MemoryRecord[]; consolidations?: Consolidation[]; findings?: Finding[]; counts: { active: number; pending: number; archived: number; expired?: number }; extracting?: boolean }>(
      `/api/cete/memories${queryStr ? `?${queryStr}` : ''}`,
    )
  },

  async consolidateMemory(payload: { action: 'draft'; sources: MemorySource[] } |
    { action: 'save'; sources: MemorySource[]; summary: string } | { action: 'release' | 'dismiss'; id: string }) {
    return fetchJson<{ summary?: string; group?: Consolidation }>('/api/cete/memories-consolidate',
      { method: 'POST', body: JSON.stringify(payload) })
  },

  async publishMemory(source: MemoryRecord, roomId: string, content: string, pinned = false) {
    const { id, updatedAtMs } = source
    return fetchJson<{ memory: MemoryRecord }>('/api/cete/memories-publish',
      { method: 'POST', body: JSON.stringify({ id, updatedAtMs, roomId, content, pinned }) })
  },
  async saveMemory(payload: MemorySavePayload): Promise<{ memory: MemoryRecord; counts: { active: number; pending: number; archived: number; expired?: number } }> {
    return fetchJson<{ memory: MemoryRecord; counts: { active: number; pending: number; archived: number; expired?: number } }>(
      '/api/cete/memories-save',
      { method: 'POST', body: JSON.stringify(payload) },
    )
  },

  async memoryAction(id: string, action: 'archive' | 'restore' | 'remove' = 'archive'): Promise<{ counts: { active: number; pending: number; archived: number; expired?: number } }> {
    return fetchJson<{ counts: { active: number; pending: number; archived: number; expired?: number } }>(
      '/api/cete/memories-delete',
      { method: 'POST', body: JSON.stringify({ id, action }) },
    )
  },

  async confirmMemory(payload: {
    id: string
    action: 'approve' | 'dismiss' | 'replace'
    scope?: MemoryScope
    scopeId?: string
    type?: MemoryType
    content?: string
    pinned?: boolean
  }): Promise<{ applied?: MemoryRecord; dismissed?: boolean; alreadyHandled?: boolean; stale?: boolean; reason?: string; counts: { active: number; pending: number; archived: number; expired?: number } }> {
    return fetchJson<{ applied?: MemoryRecord; dismissed?: boolean; alreadyHandled?: boolean; stale?: boolean; reason?: string; counts: { active: number; pending: number; archived: number; expired?: number } }>(
      '/api/cete/memories-confirm',
      { method: 'POST', body: JSON.stringify(payload) },
    )
  },

  async draftSkill(payload: { botId: string; sessionId?: string; messageId?: string; scope?: 'turn' | 'recent3'; hint?: string }, signal?: AbortSignal): Promise<SkillDraftPayload> {
    const res = await fetchJson<{ ok: true; draft: SkillDraftPayload }>('/api/cete/skills-draft', {
      method: 'POST',
      body: JSON.stringify(payload),
      signal,
    })
    return res.draft
  },

  async rollbackSkill(id: string, version: number): Promise<SkillRecord> {
    const res = await fetchJson<{ ok: true; skill: SkillRecord }>('/api/cete/skills-rollback', {
      method: 'POST',
      body: JSON.stringify({ id, version }),
    })
    return res.skill
  },

  async importSkillMarkdown(markdown: string, overwrite = false): Promise<SkillRecord> {
    const res = await fetchJson<{ ok: true; skill: SkillRecord }>('/api/cete/skills-import', {
      method: 'POST',
      body: JSON.stringify({ markdown, overwrite }),
    })
    return res.skill
  },

  async exportSkillMarkdown(id: string): Promise<{ fileName: string; markdown: string }> {
    return fetchJson<{ fileName: string; markdown: string }>(
      `/api/cete/skills-export?id=${encodeURIComponent(id)}`,
    )
  },

  taskText(params: URLSearchParams, signal: AbortSignal) {
    return fetchJson<TaskTextPage>('/api/cete/task-text?' + params, { signal })
  },

  results(conversationId: string, before: string, signal: AbortSignal, sessionId?: string) {
    const params = new URLSearchParams({ conversationId, before, results: '1' })
    if (sessionId) params.set('sessionId', sessionId)
    return fetchJson<{ tasks: CollabTaskRecord[]; more: boolean }>('/api/cete/tasks?' + params, { signal })
  },

  async listTasks(params?: { chainId?: string; taskId?: string; reviewsOnly?: boolean; status?: CollabTaskStatus | 'active' | 'all'; ownerId?: string; conversationId?: string; sessionId?: string; limit?: number }): Promise<{ tasks: CollabTaskRecord[]; activeCount: number }> {
    const qs = new URLSearchParams({ preview: '1' })
    if (params?.taskId) qs.set('taskId', params.taskId)
    if (params?.chainId) qs.set('chainId', params.chainId)
    if (params?.reviewsOnly) qs.set('reviewsOnly', '1')
    if (params?.status) qs.set('status', params.status)
    if (params?.ownerId) qs.set('ownerId', params.ownerId)
    if (params?.conversationId) qs.set('conversationId', params.conversationId)
    if (params?.sessionId) qs.set('sessionId', params.sessionId)
    if (params?.limit) qs.set('limit', String(params.limit))
    const query = qs.toString()
    return fetchJson<{ tasks: CollabTaskRecord[]; activeCount: number }>(`/api/cete/tasks${query ? `?${query}` : ''}`)
  },

  previewWorkspaceFile(botId: string, file: string, signal: AbortSignal, sessionId?: string) {
    const params = new URLSearchParams({ botId, file })
    if (sessionId) params.set('sessionId', sessionId)
    return fetchJson<{ text: string | null }>('/api/cete/workspace-preview?' + params, { signal })
  },

  previewDelivery(reviewTask: string, conversationId: string, file: string, signal: AbortSignal, sessionId?: string) {
    const params = new URLSearchParams({ reviewTask, conversationId, file })
    if (sessionId) params.set('sessionId', sessionId)
    return fetchJson<{ text: string | null }>('/api/cete/tasks?' + params, { signal })
  },

  reviewTask(reviewTask: string, conversationId: string, signal: AbortSignal, sessionId?: string) {
    const params = new URLSearchParams({ reviewTask, conversationId })
    if (sessionId) params.set('sessionId', sessionId)
    return fetchJson<{ task: CollabTaskRecord; requestText?: string }>('/api/cete/tasks?' + params, { signal })
  },

  async acceptedVersion(task: CollabTaskRecord) {
    const params = new URLSearchParams({ acceptedVersion: task.id, conversationId: task.conversationId })
    if (task.sessionId) params.set('sessionId', task.sessionId)
    return fetchJson<{ taskId: string; artifacts: Record<string, string> }>('/api/cete/tasks?' + params)
  },

  async createAsyncTask(input: { inspectOnly?: boolean; ownerIdOrName: string; objective: string; conversationId?: string; postResultToConversation?: boolean }): Promise<CollabTaskRecord> {
    const res = await fetchJson<{ task: CollabTaskRecord }>('/api/cete/tasks', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'create', ...input }),
    })
    return res.task
  },

  async answerTask(taskId: string, conversationId: string, questionId: string, message: string, quiet = false, sessionId?: string) {
    return fetchJson<{ saved?: boolean }>('/api/cete/tasks', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'answer', taskId, sessionId, conversationId, questionId, message, ...(quiet && { quiet }) }),
    })
  },

  async setTaskPaused(taskId: string, pause: boolean, reviewAtMs?: number, sessionId?: string): Promise<CollabTaskRecord> {
    const res = await fetchJson<{ task: CollabTaskRecord }>('/api/cete/tasks', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: pause ? 'pause' : reviewAtMs != null ? 'retry-review' : 'resume', taskId, sessionId, reviewAtMs }),
    })
    return res.task
  },

  async cancelAsyncTask(taskId: string, sessionId?: string): Promise<CollabTaskRecord> {
    const res = await fetchJson<{ task: CollabTaskRecord }>('/api/cete/tasks', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'cancel', taskId, sessionId }),
    })
    return res.task
  },

  async deleteAsyncTask(taskId: string, sessionId?: string): Promise<void> {
    await fetchJson('/api/cete/tasks', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'delete', taskId, sessionId }),
    })
  },

  steerConsultation(taskId: string, message: string) {
    return fetchJson<{ taskId: string; delivered: 'queued' }>('/api/cete/tasks', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'steer-dm', taskId, message }),
    })
  },

  async steerAsyncTask(taskId: string, message: string, sessionId?: string): Promise<{ taskId: string; ownerName: string; delivered: 'live' | 'queued' }> {
    return fetchJson<{ taskId: string; ownerName: string; delivered: 'live' | 'queued' }>('/api/cete/tasks', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'steer', taskId, message, sessionId }),
    })
  },

  async listInbox(params?: { unreadOnly?: boolean; limit?: number }): Promise<{ items: InboxItemRecord[]; unreadCount: number }> {
    const qs = new URLSearchParams({ preview: '1' })
    if (params?.unreadOnly) qs.set('unreadOnly', '1')
    if (params?.limit) qs.set('limit', String(params.limit))
    const query = qs.toString()
    return fetchJson<{ items: InboxItemRecord[]; unreadCount: number }>(`/api/cete/inbox${query ? `?${query}` : ''}`)
  },

  async markInboxRead(id: string): Promise<{ unreadCount: number }> {
    return fetchJson<{ unreadCount: number }>('/api/cete/inbox', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'read', id }),
    })
  },

  async markAllInboxRead(): Promise<{ unreadCount: number }> {
    return fetchJson<{ unreadCount: number }>('/api/cete/inbox', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'read_all' }),
    })
  },

  async deleteInboxItem(id: string): Promise<{ unreadCount: number }> {
    return fetchJson<{ unreadCount: number }>('/api/cete/inbox', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'delete', id }),
    })
  },

  outbox(botId: string, body?: Record<string, unknown>, sessionId?: string) {
    const params = new URLSearchParams({ botId })
    if (sessionId !== undefined) params.set('sessionId', sessionId)
    return fetchJson<DeliverySnapshot>('/api/cete/outbox?' + params, body ? {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, sessionId }),
    } : {})
  },

  async sendStream(
    params: { botId: string; sessionId?: string; watchId?: string; text: string; attachmentIds?: string[]; explicitSkillIds?: string[]; roomMode?: RoomMode; maxTurns?: number; asyncDispatch?: boolean; resumeFromMessageId?: string },
    onEvent: (event: CeteStreamEvent) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    const res = await fetch('/api/cete/send', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'content-type': 'application/json',
        accept: 'text/event-stream',
      },
      body: JSON.stringify({ ...params, stream: true }),
      signal,
    })

    if (!res.ok) {
      const txt = await res.text().catch(() => '')
      let parsedError = ''
      if (txt) {
        try {
          const parsed = JSON.parse(txt) as { error?: string }
          if (typeof parsed?.error === 'string') parsedError = parsed.error
        } catch {
          // Non-JSON error body; fall through to raw text / HTTP status
        }
      }
      throw new Error((parsedError && t(parsedError)) || txt || `HTTP ${res.status}`)
    }

    if (!res.body) return
    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''

    const emitBlock = (block: string) => {
      for (const rawLine of block.split(/\r?\n/)) {
        const line = rawLine.trim()
        if (!line.startsWith('data:')) continue
        const payload = line.slice(5).trim()
        if (!payload) continue
        try {
          onEvent(JSON.parse(payload) as CeteStreamEvent)
        } catch {
          // Ignore malformed SSE line
        }
      }
    }

    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) {
          buffer += decoder.decode()
          if (buffer.trim()) emitBlock(buffer)
          break
        }
        buffer += decoder.decode(value, { stream: true })
        const parts = buffer.split(/\r?\n\r?\n/)
        buffer = parts.pop() ?? ''
        for (const block of parts) emitBlock(block)
      }
    } finally {
      reader.releaseLock()
    }
  },
}
