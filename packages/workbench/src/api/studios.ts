import type { GoalRecord } from '@cete/contracts/goals.ts'
import type { StudioInput } from '@cete/contracts/studios.ts'
import { legacySessionId } from '@cete/contracts/sessions/catalog.ts'
import { cetePaths } from '@cete/contracts/route.ts'
import { t } from '../i18n/index.ts'
import { fetchJson } from './http.ts'

type StudioTarget = Pick<GoalRecord, 'conversationId' | 'sessionId' | 'id'>

function scope(conversationId: string, sessionId?: string) {
  const params = new URLSearchParams({ conversationId })
  if (sessionId) params.set('sessionId', sessionId)
  return params
}

export const studiosApi = {
  startStudio(input: StudioInput) {
    return fetchJson<{ goal: GoalRecord }>(cetePaths.studios, { method: 'POST', body: JSON.stringify({ ...input, action: 'start' }) })
  },

  async studioGoals(conversationId: string, sessionId: string | undefined, signal: AbortSignal) {
    const { goals } = await fetchJson<{ goals: GoalRecord[] }>(cetePaths.goals + '?' + scope(conversationId, sessionId), { signal })
    const legacy = legacySessionId(conversationId)
    return goals.filter(goal => goal.studio && goal.conversationId === conversationId &&
      (goal.sessionId ?? legacy) === (sessionId ?? legacy))
  },

  controlStudio({ id, conversationId, sessionId }: StudioTarget, action: 'pause' | 'resume' | 'cancel', guidance?: string) {
    return fetchJson<{ goal: GoalRecord }>(cetePaths.goals, {
      method: 'POST', body: JSON.stringify({ id, conversationId, sessionId, action, guidance: action === 'resume' ? guidance : undefined }),
    })
  },

  async studioResult({ id, conversationId, sessionId }: StudioTarget, signal: AbortSignal): Promise<string> {
    const params = scope(conversationId, sessionId)
    params.set('id', id)
    const { goal } = await fetchJson<{ goal: GoalRecord & { result?: string } }>(cetePaths.goals + '?' + params, { signal })
    if (goal.status !== 'completed' || !goal.result) throw Error(t("The studio report is temporarily unavailable."))
    return goal.result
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
