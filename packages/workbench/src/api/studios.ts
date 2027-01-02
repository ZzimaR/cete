import type { StudioRun, StudioInput } from '@cete/contracts/studios.ts'
import { legacySessionId } from '@cete/contracts/sessions/catalog.ts'
import { cetePaths } from '@cete/contracts/route.ts'
import { t } from '../i18n/index.ts'
import { fetchJson } from './http.ts'

type StudioTarget = Pick<StudioRun, 'conversationId' | 'sessionId' | 'id'>

function scope(conversationId: string, sessionId?: string) {
  const params = new URLSearchParams({ conversationId })
  if (sessionId) params.set('sessionId', sessionId)
  return params
}

export const studiosApi = {
  startStudio(input: StudioInput) {
    return fetchJson<{ run: StudioRun }>(cetePaths.studios, { method: 'POST', body: JSON.stringify({ ...input, action: 'start' }) })
  },

  async studioRuns(conversationId: string, sessionId: string | undefined, signal: AbortSignal) {
    const { runs } = await fetchJson<{ runs: StudioRun[] }>(cetePaths.studioRuns + '?' + scope(conversationId, sessionId), { signal })
    const legacy = legacySessionId(conversationId)
    return runs.filter(run => run.studio && run.conversationId === conversationId &&
      (run.sessionId ?? legacy) === (sessionId ?? legacy))
  },

  controlStudio({ id, conversationId, sessionId }: StudioTarget, action: 'pause' | 'resume' | 'cancel', guidance?: string) {
    return fetchJson<{ run: StudioRun }>(cetePaths.studioRuns, {
      method: 'POST', body: JSON.stringify({ id, conversationId, sessionId, action, guidance: action === 'resume' ? guidance : undefined }),
    })
  },

  async studioResult({ id, conversationId, sessionId }: StudioTarget, signal: AbortSignal): Promise<string> {
    const params = scope(conversationId, sessionId)
    params.set('id', id)
    const { run } = await fetchJson<{ run: StudioRun & { result?: string } }>(cetePaths.studioRuns + '?' + params, { signal })
    if (run.status !== 'completed' || !run.result) throw Error(t("The studio report is temporarily unavailable."))
    return run.result
  },

  async studioArchive({ id, conversationId, sessionId }: StudioTarget) {
    const params = scope(conversationId, sessionId)
    params.set('id', id)
    const response = await fetch(cetePaths.studios + '?' + params, { credentials: 'same-origin' })
    if (!response.ok || response.headers.get('content-type')?.split(';')[0] !== 'application/zip') {
      throw Error(t("Could not download the archive. Check the delivery record and try again."))
    }
    return response.blob()
  },
}
