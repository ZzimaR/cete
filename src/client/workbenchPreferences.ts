import { useSyncExternalStore } from 'react'
import { defaultTheme, isThemeName, type ThemeName } from '../shared/themes/index.ts'

export interface WorkbenchPreferences {
  theme: 'system' | 'light' | 'dark'
  /** The chosen theme. `theme` above is its light or dark version. */
  palette: ThemeName
  fontSize: 'small' | 'default' | 'large'
  compact: boolean
  sidebarLayout: 'sections' | 'rail' | 'project'
  reduceMotion: boolean
  previewDraftTitle: boolean
  recentLimit: number
  sessionScope: 'tree' | 'all' | 'target'
  sessionSort: 'activity' | 'created' | 'title'
  rosterSort: 'default' | 'activity' | 'name'
  sessionPreview: boolean
  showUnread: boolean
  startNewSession: boolean
  showStarters: boolean
  /** Memory and Skills stay listed under More in the sidebar. */
  navExpanded: boolean
  defaultContextMode: 'standard' | 'clean'
  sendShortcut: 'enter' | 'modifier'
  /** The user's own avatar. Empty means the account picture, or the first portrait without one. */
  portrait: string
}

export const defaults: WorkbenchPreferences = {
  theme: 'system', palette: defaultTheme, fontSize: 'default', compact: false, reduceMotion: false, sidebarLayout: 'sections',
  previewDraftTitle: true, recentLimit: 3, sessionScope: 'tree', showUnread: true, sessionSort: 'activity', rosterSort: 'default', sessionPreview: false,
  startNewSession: false, showStarters: true, navExpanded: false, defaultContextMode: 'standard', sendShortcut: 'enter', portrait: '',
}

const storageKey = 'cete.workbench.preferences.v1'
const listeners = new Set<() => void>()

function read(): WorkbenchPreferences {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) || '{}')
    const values = { ...defaults }
    for (const key of ['compact', 'reduceMotion', 'previewDraftTitle', 'showUnread', 'startNewSession', 'showStarters', 'navExpanded', 'sessionPreview'] as const) {
      if (typeof stored[key] === 'boolean') values[key] = stored[key]
    }
    if (['light', 'dark'].includes(stored.theme)) values.theme = stored.theme
    if (isThemeName(stored.palette)) values.palette = stored.palette
    if (['small', 'large'].includes(stored.fontSize)) values.fontSize = stored.fontSize
    if (['rail', 'project'].includes(stored.sidebarLayout)) values.sidebarLayout = stored.sidebarLayout
    if ([1, 3, 5, 8].includes(stored.recentLimit)) values.recentLimit = stored.recentLimit
    if (stored.sessionScope === 'tree' || stored.sessionScope === 'target' || stored.sessionScope === 'all') values.sessionScope = stored.sessionScope
    if (['created', 'title'].includes(stored.sessionSort)) values.sessionSort = stored.sessionSort
    if (['activity', 'name'].includes(stored.rosterSort)) values.rosterSort = stored.rosterSort
    if (stored.defaultContextMode === 'clean') values.defaultContextMode = 'clean'
    if (typeof stored.portrait === 'string') values.portrait = stored.portrait
    if (stored.sendShortcut === 'modifier') values.sendShortcut = 'modifier'
    return values
  } catch { return defaults }
}

let snapshot = read()
let temporary = false
function notify() { for (const listener of listeners) listener() }
function synchronize(event: StorageEvent) {
  if (event.key && event.key !== storageKey) return
  snapshot = read()
  temporary = false
  notify()
}

export function subscribeWorkbenchPreferences(listener: () => void) {
  listeners.add(listener)
  if (listeners.size === 1) window.addEventListener('storage', synchronize)
  return () => {
    listeners.delete(listener)
    if (!listeners.size) window.removeEventListener('storage', synchronize)
  }
}

/** Returns false when the choice could only be kept for this visit. */
export function updatePreferences(changes: Partial<WorkbenchPreferences>) {
  snapshot = { ...snapshot, ...changes }
  try {
    localStorage.setItem(storageKey, JSON.stringify(snapshot))
    temporary = false
  } catch { temporary = true }
  notify()
  return !temporary
}

export function prefersLessMotion() { return snapshot.reduceMotion }

export function useWorkbenchPreferences() {
  const values = useSyncExternalStore(subscribeWorkbenchPreferences, () => snapshot, () => defaults)
  return {
    ...values,
    temporary,
    attributes: {
      'data-cete-theme': values.theme,
      'data-cete-palette': values.palette,
      'data-cete-font': values.fontSize,
      'data-cete-compact': values.compact,
      'data-cete-still': values.reduceMotion,
    },
  }
}
