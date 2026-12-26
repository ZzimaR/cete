import type { WorkbenchPreferences } from '../workbenchPreferences.ts'
import type { WorkSession } from './useWorkSessions.ts'

export type SessionFilter = 'active' | 'archived' | 'all' | 'pinned' | 'drafts'

/** Filter the full catalog before taking the sidebar limit. Never mutate the shared search order. */
export function sessionList(rows: readonly WorkSession[], target: string, selected: string, pins: ReadonlySet<string>,
  filter: SessionFilter, prefs: Pick<WorkbenchPreferences, 'sessionSort' | 'recentLimit'>, title: (row: WorkSession) => string) {
  const matching = rows.filter(row => {
    if (row.targetId !== target) return false
    if (filter === 'all') return true
    if (filter === 'archived') return row.archivedAtMs !== undefined
    return row.archivedAtMs === undefined && (filter === 'pinned' ? pins.has(row.id) : filter === 'drafts' ? row.draft : true)
  })
  // Source order is pinned first, then last activity. Preserve ties and pin priority.
  if (prefs.sessionSort !== 'activity') matching.sort((a, b) => Number(pins.has(b.id)) - Number(pins.has(a.id)) ||
    (prefs.sessionSort === 'created' ? b.createdAtMs - a.createdAtMs : title(a).localeCompare(title(b))))
  const visible = matching.slice(0, prefs.recentLimit)
  const current = matching.findIndex(row => row.id === selected)
  if (current >= prefs.recentLimit) visible[visible.length - 1] = matching[current]!
  return visible
}
