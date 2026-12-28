import type { WorkbenchPreferences } from '../../preferences/workbenchPreferences.ts'
import type { WorkSession } from './useWorkSessions.ts'

export type SessionFilter = 'active' | 'archived' | 'all' | 'pinned' | 'drafts'

function isSubstantive(row: WorkSession, pins: ReadonlySet<string>) {
  return row.messageCount > 0 || Boolean(row.draft || row.hasDraft) || Boolean(row.title) || Boolean(row.project) || pins.has(row.id)
}

/** Every agent and room has an original session. It stays out of sight until used, once there is another one to show. */
export function isUnusedOriginal(row: WorkSession, all: readonly WorkSession[], selected: string, pins: ReadonlySet<string>) {
  return Boolean(row.legacy) && row.id !== selected && !isSubstantive(row, pins) &&
    all.some(other => other.targetId === row.targetId && other.id !== row.id && other.archivedAtMs === undefined)
}

/** An existing session with a local draft is still a real session, never a provisional send. */
export function visibleSessions(state: { sorted: WorkSession[]; key: string; pins: ReadonlySet<string> },
  hasDraft: (id: string) => boolean) {
  const rows = state.sorted.map(row => !row.draft && hasDraft(row.id) ? { ...row, hasDraft: true } : row)
  return rows.filter(row => !isUnusedOriginal(row, rows, state.key, state.pins))
}

/** Filter the full catalog before taking the sidebar limit. Never mutate the shared search order. */
export function sessionList(rows: readonly WorkSession[], target: string, selected: string, pins: ReadonlySet<string>,
  filter: SessionFilter, prefs: Pick<WorkbenchPreferences, 'sessionSort' | 'recentLimit'>, title: (row: WorkSession) => string) {
  const global = target === '*'
  const matching = rows.filter(row => {
    if (!global && row.targetId !== target) return false
    if (filter === 'all') return true
    if (filter === 'archived') return row.archivedAtMs !== undefined
    return row.archivedAtMs === undefined && (filter === 'pinned' ? pins.has(row.id) : filter === 'drafts' ? row.draft || row.hasDraft : true)
  })
  let pool = matching
  if (global && filter === 'active') {
    const substantive = matching.filter(row => isSubstantive(row, pins))
    if (substantive.length > 0) {
      pool = substantive
    } else {
      const currentRow = matching.find(row => row.id === selected)
      pool = currentRow ? [currentRow] : matching.slice(0, 1)
    }
  }
  const ordered = [...pool]
  // Source order is pinned first, then last activity. Preserve ties and pin priority.
  if (prefs.sessionSort !== 'activity') ordered.sort((a, b) => Number(pins.has(b.id)) - Number(pins.has(a.id)) ||
    (prefs.sessionSort === 'created' ? b.createdAtMs - a.createdAtMs : title(a).localeCompare(title(b))))
  const visible = ordered.slice(0, prefs.recentLimit)
  const current = ordered.findIndex(row => row.id === selected)
  if (current >= prefs.recentLimit) visible[visible.length - 1] = ordered[current]!
  return visible
}
