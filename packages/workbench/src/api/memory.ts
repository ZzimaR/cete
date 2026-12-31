import type { Consolidation, Finding } from '@cete/contracts/consolidation.ts'
import type {
  MemoryActionPayload,
  MemoryConfirmPayload,
  MemoryConsolidationPayload,
  MemoryFeedbackPayload,
  MemoryPublishPayload,
  MemorySavePayload,
} from '@cete/contracts/requests.ts'
import { cetePaths } from '@cete/contracts/route.ts'
import type { MemoryRecord, MemoryScope, MemoryStatus, MemoryType } from '@cete/contracts/types.ts'
import { fetchJson } from './http.ts'

export const memoryApi = {
  async memoryFeedback(input: MemoryFeedbackPayload) {
    await fetchJson(cetePaths.memoryFeedback, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input),
    })
  },

  async memoryHistory(id: string) {
    return fetchJson<{ history: Array<{ content: string; replacedAtMs: number }> }>(
      `${cetePaths.memoriesHistory}?id=` + encodeURIComponent(id),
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
  }): Promise<{ memories: MemoryRecord[]; consolidations?: Consolidation[]; findings?: Finding[]; counts: { active: number; pending: number; archived: number; expired?: number }; extracting?: boolean; sessionScoped?: boolean; savedSources?: string[]; indexedSource?: string }> {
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
    return fetchJson<{ memories: MemoryRecord[]; consolidations?: Consolidation[]; findings?: Finding[]; counts: { active: number; pending: number; archived: number; expired?: number }; extracting?: boolean; sessionScoped?: boolean; savedSources?: string[]; indexedSource?: string }>(
      `${cetePaths.memories}${queryStr ? `?${queryStr}` : ''}`,
    )
  },

  async consolidateMemory(payload: MemoryConsolidationPayload) {
    return fetchJson<{ summary?: string; group?: Consolidation }>(cetePaths.memoriesConsolidate,
      { method: 'POST', body: JSON.stringify(payload) })
  },

  async publishMemory(source: MemoryRecord, roomId: string, content: string, pinned = false) {
    const { id, updatedAtMs } = source
    return fetchJson<{ memory: MemoryRecord }>(cetePaths.memoriesPublish,
      { method: 'POST', body: JSON.stringify({ id, updatedAtMs, roomId, content, pinned } satisfies MemoryPublishPayload) })
  },

  async saveMemory(payload: MemorySavePayload): Promise<{ memory: MemoryRecord; counts: { active: number; pending: number; archived: number; expired?: number } }> {
    return fetchJson<{ memory: MemoryRecord; counts: { active: number; pending: number; archived: number; expired?: number } }>(
      cetePaths.memoriesSave,
      { method: 'POST', body: JSON.stringify(payload) },
    )
  },

  async memoryAction(id: string, action: MemoryActionPayload['action'] = 'archive'): Promise<{ counts: { active: number; pending: number; archived: number; expired?: number } }> {
    return fetchJson<{ counts: { active: number; pending: number; archived: number; expired?: number } }>(
      cetePaths.memoriesDelete,
      { method: 'POST', body: JSON.stringify({ id, action } satisfies MemoryActionPayload) },
    )
  },

  async confirmMemory(payload: MemoryConfirmPayload): Promise<{ applied?: MemoryRecord; dismissed?: boolean; alreadyHandled?: boolean; stale?: boolean; reason?: string; counts: { active: number; pending: number; archived: number; expired?: number } }> {
    return fetchJson<{ applied?: MemoryRecord; dismissed?: boolean; alreadyHandled?: boolean; stale?: boolean; reason?: string; counts: { active: number; pending: number; archived: number; expired?: number } }>(
      cetePaths.memoriesConfirm,
      { method: 'POST', body: JSON.stringify(payload) },
    )
  },
}
