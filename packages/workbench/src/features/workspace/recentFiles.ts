import { legacySessionId, type SessionListItem } from '@cete/contracts/sessions/catalog.ts'
import { projectName } from './projects.ts'
import type { CollabTaskRecord, FileChange, MessageRecord } from '@cete/contracts/types.ts'

export interface FileLocation {
  targetId: string
  sessionId?: string
  project?: string
  place: string
}

export type RecentChange = FileChange & FileLocation & { at: number; key: string }

export function fileLocations(botId: string, sessions: SessionListItem[], tasks: CollabTaskRecord[],
  titleFor: (row: SessionListItem) => string): FileLocation[] {
  const places = new Map<string, FileLocation>()
  const add = (targetId: string, sessionId: string | undefined, label: string, row?: SessionListItem) => {
    if (sessionId === legacySessionId(targetId)) sessionId = undefined
    const key = JSON.stringify([targetId, sessionId])
    if (places.has(key)) return
    const project = row?.project?.cwd
    const folder = project && projectName(project)
    const place = [folder, label].filter((part, i, all) => part && all.indexOf(part) === i).join(' · ')
    places.set(key, { targetId, sessionId, project, place })
  }
  for (const row of sessions.filter(s => s.targetId === botId && s.messageCount > 0)
    .sort((a, b) => (b.lastAtMs ?? b.updatedAtMs) - (a.lastAtMs ?? a.updatedAtMs)).slice(0, 3)) {
    add(botId, row.id, titleFor(row), row)
  }
  for (const task of tasks) {
    if (task.conversationId === botId) continue
    const id = task.sessionId ?? legacySessionId(task.conversationId)
    const row = sessions.find(s => s.targetId === task.conversationId && s.id === id)
    add(task.conversationId, task.sessionId, task.conversationName ?? '', row)
  }
  return [...places.values()].slice(0, 6)
}

/** A path is relative to its project. Without a binding, keep distinct histories separate. */
export async function recentFiles(botId: string, places: FileLocation[],
  read: (place: FileLocation) => Promise<MessageRecord[]>) {
  const pages = await Promise.allSettled(places.map(async place => (await read(place))
    .filter(m => m.role === 'bot' && (m.senderId ?? place.targetId) === botId)
    .flatMap(m => (m.changes ?? []).map(change => ({
      ...change, ...place, at: m.timestampMs,
      key: JSON.stringify([place.project || [place.targetId, place.sessionId], change.folder, change.file]),
    })))))
  const seen = new Set<string>()
  const files = pages.flatMap(page => page.status === 'fulfilled' ? page.value : [])
    .sort((a, b) => b.at - a.at).filter(file => !seen.has(file.key) && seen.add(file.key)).slice(0, 5)
  return { files, incomplete: pages.some(page => page.status === 'rejected') }
}
