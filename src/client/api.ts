import type {
  BotTeamActivityResult,
  CeteStatusSnapshot,
  CeteStreamEvent,
  MessageRecord,
  ProjectRecord,
  ProjectRole,
  PublicAttachment,
  PublicBotRecord,
  RoleMemoryConfig,
  RoomMode,
  SkillRecord,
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
  projectRoles?: ProjectRole[]
  roleMemory?: Partial<RoleMemoryConfig>
  roomMode?: RoomMode
  maxTurns?: number
  cwd?: string
}

export interface ProjectCreatePayload {
  name: string
  goal: string
  acceptance: string
  plan?: string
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

  async deleteBot(id: string): Promise<void> {
    await fetchJson<{ ok: true }>('/api/cete/bots-delete', {
      method: 'POST',
      body: JSON.stringify({ id }),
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

  async getMessages(botId: string, limit = 80, beforeSeq?: number) {
    const params = new URLSearchParams({ botId, limit: String(limit) })
    if (beforeSeq !== undefined) params.set('beforeSeq', String(beforeSeq))
    return fetchJson<{ ok: true; bot: PublicBotRecord; messages: MessageRecord[]; hasMore: boolean }>(
      `/api/cete/messages?${params}`,
    )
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

  async sendStream(
    params: { botId: string; text: string; attachmentIds?: string[]; roomMode?: RoomMode; maxTurns?: number },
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
