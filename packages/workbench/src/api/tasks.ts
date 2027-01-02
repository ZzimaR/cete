import type { InboxPayload, TaskActionPayload, TaskCreatePayload, TaskTextTarget } from '@cete/contracts/requests.ts'
import { cetePaths } from '@cete/contracts/route.ts'
import type { TaskTextPage, CollabTaskRecord, CollabTaskStatus, InboxItemRecord } from '@cete/contracts/types.ts'
import { fetchJson } from './http.ts'

function taskTextUrl(target: TaskTextTarget, mode: number | 'download') {
  const { id, field, conversationId = '' } = target
  const params = new URLSearchParams({ id, field, conversationId })
  if (mode === 'download') params.set('download', '1')
  else params.set('offset', String(mode))
  return `${cetePaths.taskText}?${params}`
}

export const tasksApi = {
  report(id: string, conversationId: string, sessionId: string | undefined, signal: AbortSignal) {
    const params = new URLSearchParams({ report: id, conversationId })
    if (sessionId) params.set('sessionId', sessionId)
    return fetchJson<{ text: string; outdated: boolean }>(cetePaths.tasks + '?' + params, { signal })
  },

  taskText(query: (TaskTextTarget & { offset: number }) | URLSearchParams, signal: AbortSignal) {
    const url = query instanceof URLSearchParams ? `${cetePaths.taskText}?${query}` : taskTextUrl(query, query.offset)
    return fetchJson<TaskTextPage>(url, { signal })
  },

  taskTextDownloadUrl(target: TaskTextTarget) {
    return taskTextUrl(target, 'download')
  },

  results(conversationId: string, before: string, signal: AbortSignal, sessionId?: string) {
    const params = new URLSearchParams({ conversationId, before, results: '1' })
    if (sessionId) params.set('sessionId', sessionId)
    return fetchJson<{ tasks: CollabTaskRecord[]; more: boolean }>(cetePaths.tasks + '?' + params, { signal })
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
    return fetchJson<{ tasks: CollabTaskRecord[]; activeCount: number }>(`${cetePaths.tasks}${query ? `?${query}` : ''}`)
  },

  previewDelivery(reviewTask: string, conversationId: string, file: string, signal: AbortSignal, sessionId?: string) {
    const params = new URLSearchParams({ reviewTask, conversationId, file })
    if (sessionId) params.set('sessionId', sessionId)
    return fetchJson<{ text: string | null }>(cetePaths.tasks + '?' + params, { signal })
  },

  reviewTask(reviewTask: string, conversationId: string, signal: AbortSignal, sessionId?: string) {
    const params = new URLSearchParams({ reviewTask, conversationId })
    if (sessionId) params.set('sessionId', sessionId)
    return fetchJson<{ task: CollabTaskRecord; requestText?: string }>(cetePaths.tasks + '?' + params, { signal })
  },

  async acceptedVersion(task: CollabTaskRecord) {
    const params = new URLSearchParams({ acceptedVersion: task.id, conversationId: task.conversationId })
    if (task.sessionId) params.set('sessionId', task.sessionId)
    return fetchJson<{ taskId: string; artifacts: Record<string, string> }>(cetePaths.tasks + '?' + params)
  },

  async createAsyncTask(input: Omit<TaskCreatePayload, 'action'>): Promise<CollabTaskRecord> {
    const res = await fetchJson<{ task: CollabTaskRecord }>(cetePaths.tasks, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'create', ...input } satisfies TaskActionPayload),
    })
    return res.task
  },

  async answerTask(taskId: string, conversationId: string, questionId: string, message: string, quiet = false, sessionId?: string) {
    return fetchJson<{ saved?: boolean }>(cetePaths.tasks, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'answer', taskId, sessionId, conversationId, questionId, message, ...(quiet && { quiet }) } satisfies TaskActionPayload),
    })
  },

  async setTaskPaused(taskId: string, pause: boolean, reviewAtMs?: number, sessionId?: string): Promise<CollabTaskRecord> {
    const action: TaskActionPayload = !pause && reviewAtMs != null
      ? { action: 'retry-review', taskId, sessionId, reviewAtMs }
      : { action: pause ? 'pause' : 'resume', taskId, sessionId }
    const res = await fetchJson<{ task: CollabTaskRecord }>(cetePaths.tasks, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(action),
    })
    return res.task
  },

  async cancelAsyncTask(taskId: string, sessionId?: string): Promise<CollabTaskRecord> {
    const res = await fetchJson<{ task: CollabTaskRecord }>(cetePaths.tasks, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'cancel', taskId, sessionId } satisfies TaskActionPayload),
    })
    return res.task
  },

  async deleteAsyncTask(taskId: string, sessionId?: string): Promise<void> {
    await fetchJson(cetePaths.tasks, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'delete', taskId, sessionId } satisfies TaskActionPayload),
    })
  },

  steerConsultation(taskId: string, message: string) {
    return fetchJson<{ taskId: string; delivered: 'queued' }>(cetePaths.tasks, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'steer-dm', taskId, message } satisfies TaskActionPayload),
    })
  },

  async steerAsyncTask(taskId: string, message: string, sessionId?: string): Promise<{ taskId: string; ownerName: string; delivered: 'live' | 'queued' }> {
    return fetchJson<{ taskId: string; ownerName: string; delivered: 'live' | 'queued' }>(cetePaths.tasks, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'steer', taskId, message, sessionId } satisfies TaskActionPayload),
    })
  },

  async listInbox(params?: { unreadOnly?: boolean; limit?: number }): Promise<{ items: InboxItemRecord[]; unreadCount: number }> {
    const qs = new URLSearchParams({ preview: '1' })
    if (params?.unreadOnly) qs.set('unreadOnly', '1')
    if (params?.limit) qs.set('limit', String(params.limit))
    const query = qs.toString()
    return fetchJson<{ items: InboxItemRecord[]; unreadCount: number }>(`${cetePaths.inbox}${query ? `?${query}` : ''}`)
  },

  async markInboxRead(id: string): Promise<{ unreadCount: number }> {
    return fetchJson<{ unreadCount: number }>(cetePaths.inbox, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'read', id } satisfies InboxPayload),
    })
  },

  async markAllInboxRead(): Promise<{ unreadCount: number }> {
    return fetchJson<{ unreadCount: number }>(cetePaths.inbox, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'read_all' } satisfies InboxPayload),
    })
  },

  async deleteInboxItem(id: string): Promise<{ unreadCount: number }> {
    return fetchJson<{ unreadCount: number }>(cetePaths.inbox, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'delete', id } satisfies InboxPayload),
    })
  },
}
