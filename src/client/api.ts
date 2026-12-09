import type { HistorySearchHit, ScheduledRun, ScheduledTask, TeamDraft } from '../shared/types.ts'
import type {
  BotTeamActivityResult,
  CeteStatusSnapshot,
  CeteStreamEvent,
  CompactionSummary,
  MessageRecord,
  ProjectRecord,
  ProjectRole,
  ProjectStreamEvent,
  PublicAttachment,
  PublicBotRecord,
  RoleMemoryConfig,
  RoomMode,
  SkillRecord,
  WorkspaceFilesSnapshot,
} from '../shared/types.ts'

export interface SkillSavePayload {
  id?: string
  name: string
  description?: string
  instructions: string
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
  deniedTools?: string[]
  projectRoles?: ProjectRole[]
  roleMemory?: Partial<RoleMemoryConfig>
  channelMemory?: string
  roomMode?: RoomMode
  maxTurns?: number
  cwd?: string
  timeoutSec?: number | null
  canManageBots?: boolean
}

export interface ProjectCreatePayload {
  name: string
  goal: string
  acceptance: string
  plan?: string
  excludedPaths?: string[]
  teamRoomId?: string
  projectMemory?: string
  useRoleMemory?: boolean
  suggestMemory?: boolean
  maxQaReturns?: number
  maxTotalStages?: number
}

export interface ProjectUpdatePayload {
  id: string
  name?: string
  goal?: string
  acceptance?: string
  plan?: string
  excludedPaths?: string[]
  teamRoomId?: string
  projectMemory?: string
  useRoleMemory?: boolean
  suggestMemory?: boolean
  maxQaReturns?: number
  maxTotalStages?: number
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
    const errObj = parsed as { error?: string } | null
    throw new Error(errObj?.error || `Request failed (HTTP ${res.status})`)
  }
  return parsed as T
}

export const ceteApi = {
  getStatus(): Promise<CeteStatusSnapshot> {
    return fetchJson<CeteStatusSnapshot>('/api/cete/status')
  },

  async listBots(): Promise<PublicBotRecord[]> {
    const res = await fetchJson<{ ok: true; bots: PublicBotRecord[] }>('/api/cete/bots')
    return res.bots
  },

  async saveBot(payload: BotSavePayload): Promise<PublicBotRecord> {
    const res = await fetchJson<{ ok: true; bot: PublicBotRecord }>('/api/cete/bots-save', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
    return res.bot
  },

  async listWorkspaceFiles(botId: string): Promise<WorkspaceFilesSnapshot> {
    return fetchJson<{ ok: true } & WorkspaceFilesSnapshot>(`/api/cete/workspace-files?botId=${encodeURIComponent(botId)}`)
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

  async getMessages(botId: string, limit = 80, beforeSeq?: number, cursorId?: string, prefix?: string) {
    const params = new URLSearchParams({ botId, limit: String(limit) })
    if (prefix) params.set('prefix', prefix)
    if (cursorId) params.set('cursorId', cursorId)
    if (beforeSeq !== undefined) params.set('beforeSeq', String(beforeSeq))
    return fetchJson<{ ok: true; bot: PublicBotRecord; messages: MessageRecord[]; hasMore: boolean; prefix?: string; reset?: boolean; compaction?: CompactionSummary | null }>(
      `/api/cete/messages?${params}`,
    )
  },

  async compactHistory(botId: string, keepRecent?: number): Promise<{ compaction: CompactionSummary | null; summarizedNow: number }> {
    const res = await fetchJson<{ ok: true; compaction: CompactionSummary | null; summarizedNow: number }>('/api/cete/compact', {
      method: 'POST',
      body: JSON.stringify({ botId, ...(keepRecent !== undefined ? { keepRecent } : {}) }),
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

  async clearMessages(botId: string): Promise<void> {
    await fetchJson<{ ok: true }>('/api/cete/messages-clear', {
      method: 'POST',
      body: JSON.stringify({ botId }),
    })
  },

  async deleteMessage(botId: string, messageId: string, truncateAfter = false): Promise<{ deletedCount: number; remaining: number }> {
    return fetchJson<{ ok: true; deletedCount: number; remaining: number }>('/api/cete/messages-delete', {
      method: 'POST',
      body: JSON.stringify({ botId, messageId, truncateAfter }),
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

  async searchHistory(query: string): Promise<HistorySearchHit[]> {
    const res = await fetchJson<{ hits: HistorySearchHit[] }>(`/api/cete/history-search?q=${encodeURIComponent(query)}`)
    return res.hits
  },

  async draftTeam(prompt: string, singleRole: boolean): Promise<TeamDraft> {
    const res = await fetchJson<{ draft: TeamDraft }>('/api/cete/team-draft', {
      method: 'POST', body: JSON.stringify({ prompt, singleRole }),
    })
    return res.draft
  },

  async saveTeamDraft(draft: TeamDraft): Promise<PublicBotRecord[]> {
    const res = await fetchJson<{ bots: PublicBotRecord[] }>('/api/cete/team-draft-save', {
      method: 'POST', body: JSON.stringify(draft),
    })
    return res.bots
  },

  async listHostTools(): Promise<Array<{ name: string; description: string }>> {
    const res = await fetchJson<{ tools: Array<{ name: string; description: string }> }>('/api/cete/host-tools')
    return res.tools
  },

  async schedules(input?: { action: 'save' | 'remove' | 'run'; id?: string; task?: Omit<ScheduledTask, 'id' | 'nextAtMs'> & { id?: string } }) {
    return fetchJson<{ tasks: ScheduledTask[]; runs: ScheduledRun[] }>('/api/cete/schedules',
      input ? { method: 'POST', body: JSON.stringify(input) } : undefined,
    )
  },

  async confirmProject(id: string, revision: string): Promise<ProjectRecord> {
    const res = await fetchJson<{ project: ProjectRecord }>('/api/cete/projects-confirm', {
      method: 'POST', body: JSON.stringify({ id, revision }),
    })
    return res.project
  },

  async listProjects(): Promise<ProjectRecord[]> {
    const res = await fetchJson<{ ok: true; projects: ProjectRecord[] }>('/api/cete/projects')
    return res.projects
  },

  async getProject(id: string): Promise<ProjectRecord> {
    const res = await fetchJson<{ ok: true; project: ProjectRecord }>(
      `/api/cete/project?id=${encodeURIComponent(id)}`,
    )
    return res.project
  },

  async createProject(payload: ProjectCreatePayload): Promise<ProjectRecord> {
    const res = await fetchJson<{ ok: true; project: ProjectRecord }>('/api/cete/projects-create', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
    return res.project
  },

  async updateProject(payload: ProjectUpdatePayload): Promise<ProjectRecord> {
    const res = await fetchJson<{ ok: true; project: ProjectRecord }>('/api/cete/projects-update', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
    return res.project
  },

  async projectAction(id: string, action: 'pause' | 'resume' | 'stop'): Promise<ProjectRecord> {
    const res = await fetchJson<{ ok: true; project: ProjectRecord }>('/api/cete/projects-action', {
      method: 'POST',
      body: JSON.stringify({ id, action }),
    })
    return res.project
  },

  async deleteProject(id: string): Promise<void> {
    await fetchJson<{ ok: true }>('/api/cete/projects-delete', {
      method: 'POST',
      body: JSON.stringify({ id }),
    })
  },

  async streamProject(
    id: string,
    onEvent: (event: ProjectStreamEvent) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    const res = await fetch(`/api/cete/project-stream?id=${encodeURIComponent(id)}`, {
      method: 'GET',
      credentials: 'same-origin',
      headers: { accept: 'text/event-stream' },
      signal,
    })
    if (!res.ok || !res.body) return
    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        let idx: number
        while ((idx = buffer.indexOf('\n\n')) >= 0) {
          const block = buffer.slice(0, idx)
          buffer = buffer.slice(idx + 2)
          for (const rawLine of block.split('\n')) {
            const line = rawLine.trim()
            if (!line.startsWith('data:')) continue
            const payload = line.slice(5).trim()
            if (!payload) continue
            try {
              onEvent(JSON.parse(payload) as ProjectStreamEvent)
            } catch {}
          }
        }
      }
    } finally {
      reader.releaseLock()
    }
  },

  async sendStream(
    params: { botId: string; text: string; attachmentIds?: string[]; roomMode?: RoomMode; maxTurns?: number; resumeFromMessageId?: string },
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
      try {
        const parsed = JSON.parse(txt) as { error?: string }
        throw new Error(parsed.error || `HTTP ${res.status}`)
      } catch (e) {
        if (e instanceof Error && e.message !== txt) throw e
        throw new Error(txt || `HTTP ${res.status}`)
      }
    }

    if (!res.body) return
    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''

    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        let idx: number
        while ((idx = buffer.indexOf('\n\n')) >= 0) {
          const block = buffer.slice(0, idx)
          buffer = buffer.slice(idx + 2)
          for (const rawLine of block.split('\n')) {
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
      }
    } finally {
      reader.releaseLock()
    }
  },
}
