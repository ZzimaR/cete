import type { WorkbenchPreferences } from '../../preferences/workbenchPreferences.ts'
import type { WorkSession } from './useWorkSessions.ts'
import type { SessionAction } from '../attention/sessionActivity.ts'
import { folderKey } from '../workspace/projects.ts'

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

/** The full filtered list. Never mutate the shared search order. */
export function orderedSessions(rows: readonly WorkSession[], target: string, selected: string, pins: ReadonlySet<string>,
  filter: SessionFilter, prefs: Pick<WorkbenchPreferences, 'sessionSort'>, title: (row: WorkSession) => string) {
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
  return ordered
}

/** The selected session holds its place even if it falls outside the recent list. */
export function limitSessions(ordered: readonly WorkSession[], selected: string, limit: number) {
  const current = ordered.findIndex(row => row.id === selected)
  const count = current >= limit ? limit - 1 : limit
  return ordered.filter((_, index) => index < count || index === current)
}

/** Leave room for older live work, giving requests priority. Preserve the user's sort order. */
export function sessionWindow(rows: readonly WorkSession[], selected: string, limit: number,
  activity: ReadonlyMap<string, readonly SessionAction[]>, expanded: boolean) {
  const recent = new Set(limitSessions(rows, selected, limit))
  const busy = rows.filter(row => !recent.has(row) && activity.has(row.id))
  const urgent = (row: WorkSession) => activity.get(row.id)?.some(item => item.state === 'attention' || item.state === 'approval')
  const extra = 2
  const overflow = Math.max(0, busy.length - extra)
  if (!expanded && overflow) busy.sort((a, b) => Number(urgent(b)) - Number(urgent(a)))
  for (const row of expanded ? busy : busy.slice(0, extra)) recent.add(row)
  return { shown: rows.filter(row => recent.has(row)), overflow }
}

/** Only a plain, unnamed, single conversation can share its owner's row. */
export function inlineOriginal(rows: readonly WorkSession[], pins: ReadonlySet<string>, lastSession?: string) {
  const first = rows[0]
  // Clicking the owner reopens its previous session, which can be archived and absent from this list.
  if (lastSession && first?.id !== lastSession) return
  if (rows.length === 1 && first?.legacy && !first.title && !first.project && !first.muted &&
      !first.archivedAtMs && !pins.has(first.id)) return first
}

export interface SessionProjectGroup {
  key: string
  /** Empty for sessions that use a folder managed by Cete. */
  cwd: string
  rows: WorkSession[]
  shown: WorkSession[]
  overflow: number
}

/** Sessions without a project come first. Projects follow in the order of their first session. */
export function groupByProject(ordered: readonly WorkSession[], home: string, selected: string, limit: number,
  grouped = true, activity: ReadonlyMap<string, readonly SessionAction[]> = new Map(), expanded = false): SessionProjectGroup[] {
  const visible = (rows: readonly WorkSession[]) => sessionWindow(rows, selected, limit, activity, expanded)
  if (!grouped) return ordered.length ? [{ key: '', cwd: home, rows: [...ordered], ...visible(ordered) }] : []
  const groups = new Map<string, { cwd: string; rows: WorkSession[] }>()
  for (const row of ordered) {
    const cwd = row.project ? row.project.cwd : home
    const key = folderKey(cwd)
    const group = groups.get(key)
    if (group) group.rows.push(row)
    else groups.set(key, { cwd, rows: [row] })
  }
  return [...groups].sort(([a], [b]) => Number(Boolean(a)) - Number(Boolean(b)))
    .map(([key, group]) => ({ key, ...group, ...visible(group.rows) }))
}
