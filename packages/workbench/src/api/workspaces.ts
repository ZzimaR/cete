import type { StorageCleanupPayload, WorkspaceChangePayload } from '@cete/contracts/requests.ts'
import { cetePaths } from '@cete/contracts/route.ts'
import type { ChangeDetail, WorkspaceFilesSnapshot } from '@cete/contracts/types.ts'
import { fetchJson } from './http.ts'

export const workspacesApi = {
  async measureWorkspaces() {
    const res = await fetchJson<{ workspaces: { path: string; files: number; bytes: number; partial: boolean } }>(cetePaths.storageCleanup)
    return res.workspaces
  },

  async listWorkspaceFiles(botId: string, signal?: AbortSignal, previewOnly = false, sessionId?: string, subpath?: string, root?: string): Promise<WorkspaceFilesSnapshot> {
    const params = new URLSearchParams({ botId, ...(previewOnly && { preview: '1' }), ...(sessionId && { sessionId }), ...(subpath && { subpath }), ...(root && { root }) })
    return fetchJson<{ ok: true } & WorkspaceFilesSnapshot>(cetePaths.workspaceFiles + '?' + params, { signal })
  },

  async cleanupStorage(options: StorageCleanupPayload): Promise<{ historyCleared: number; attachmentsCleared: number; workspacesCleared: number }> {
    return fetchJson<{ ok: true; historyCleared: number; attachmentsCleared: number; workspacesCleared: number }>(cetePaths.storageCleanup, {
      method: 'POST',
      body: JSON.stringify(options),
    })
  },

  changeDetail(botId: string, sessionId: string | undefined, message: string, change: string, action?: 'undo' | 'redo') {
    const params = new URLSearchParams({ botId, message, change })
    if (sessionId) params.set('sessionId', sessionId)
    return fetchJson<ChangeDetail>(cetePaths.changes + '?' + params, action
      ? { method: 'POST', body: JSON.stringify({ action, confirm: change } satisfies WorkspaceChangePayload) } : {})
  },

  previewWorkspaceFile(botId: string, file: string, signal: AbortSignal, sessionId?: string, root?: string) {
    const params = new URLSearchParams({ botId, file, ...(sessionId && { sessionId }), ...(root && { root }) })
    return fetchJson<{ text: string | null }>(cetePaths.workspacePreview + '?' + params, { signal })
  },
}
