import { useSyncExternalStore } from 'react'
import type { IconName } from '../components/ui/icons.tsx'
import { t } from '../i18n/index.ts'
import { defaultTheme, isPaletteId, type PaletteId } from '../themes/index.ts'

export const sidebarLayouts = [
  ['sections', 'Sections'], ['rail', 'Room rail'],
] as const
export const sessionScopes = [
  ['tree', 'Inline under each agent'], ['all', 'Global recent at top'], ['target', 'Top, current agent or room only'],
] as const
export const sessionSorts = [
  ['activity', 'Last activity'], ['created', 'Newest first'], ['title', 'Title'],
] as const
export const rosterSorts = [
  ['default', 'Sort: Manual order'], ['activity', 'Sort: recent activity'], ['name', 'Sort: by name'],
] as const
export const recentSessionLimits = [1, 3, 5, 8].map(value => [value, String(value)] as const)
export const completionSounds = [
  ['pearl', 'Pearl drop'], ['glass', 'Sea glass'], ['whale', 'Whale song'],
  ['breeze', 'Morning breeze'], ['bubbles', 'Bubbles (original)'],
] as const

export function preferenceChoices<T extends string | number>(choices: readonly (readonly [T, string])[]) {
  return choices.map(([value, label]) => [value, t(label)] as const)
}

function storedChoice<T extends string | number>(choices: readonly (readonly [T, string])[], value: unknown) {
  return choices.find(([id]) => id === value)?.[0]
}

export const sidebarButtons = {
  collapse: 'Collapse sidebar', locate: 'Locate current session', fold: 'Expand or collapse groups', filters: 'Sort and display',
}
export type SidebarButton = keyof typeof sidebarButtons
/** Every saved profile holds an order. This one was the default until the buttons moved to the left edge. */
const formerOrder = 'locate,fold,filters,collapse'
export const navigationButtons = {
  new: 'New session', search: 'Search', inbox: 'Inbox', dock: 'Crew Dock', plugins: 'Plugins', memory: 'Memory',
}
export type NavigationButton = keyof typeof navigationButtons
export const buttonIcons = {
  locate: 'locate', fold: 'fold', filters: 'filter', collapse: 'sidebar',
  new: 'compose', search: 'search', inbox: 'mail', dock: 'fish', plugins: 'wrench', memory: 'brain',
} as const satisfies Record<SidebarButton | NavigationButton, IconName>

function knownButtons<T extends string>(value: unknown, ids: T[]): T[] {
  return Array.isArray(value) ? [...new Set(value.filter(id => ids.includes(id)))] : []
}
function orderedButtons<T extends string>(value: unknown, ids: T[]): T[] {
  return [...new Set([...knownButtons(value, ids), ...ids])]
}

export interface WorkbenchPreferences {
  /** Whether the local Antigravity is connected. ChatGPT keeps its own accounts. */
  antigravity: boolean
  /** Models kept at hand in the model list, as provider/model. */
  starredModels: string[]
  buttonOrder: SidebarButton[]
  hiddenButtons: SidebarButton[]
  navigationOrder: NavigationButton[]
  hiddenNavigation: NavigationButton[]
  theme: 'system' | 'light' | 'dark'
  /** The chosen theme. `theme` above is its light or dark version. */
  palette: PaletteId
  fontSize: 'small' | 'default' | 'large'
  compact: boolean
  sidebarLayout: typeof sidebarLayouts[number][0]
  reduceMotion: boolean
  previewDraftTitle: boolean
  /** Play Cete's sound when a reply ends or needs the user. */
  sound: boolean
  completionSound: typeof completionSounds[number][0]
  /** 0 to 100. */
  soundVolume: number
  recentLimit: number
  sessionScope: typeof sessionScopes[number][0]
  sessionSort: typeof sessionSorts[number][0]
  rosterSort: typeof rosterSorts[number][0]
  groupByFolder: boolean
  sessionPreview: boolean
  showUnread: boolean
  startNewSession: boolean
  showStarters: boolean
  defaultContextMode: 'standard' | 'clean'
  sendShortcut: 'enter' | 'modifier'
  /** What pressing send does while a reply is already running: wait in queue or interrupt and send immediately. */
  busySendBehavior: 'queue' | 'interrupt'
  /** The user's own avatar. Empty means the account picture, or the first portrait without one. */
  portrait: string
}

export const defaults: WorkbenchPreferences = {
  buttonOrder: Object.keys(sidebarButtons) as SidebarButton[], hiddenButtons: [],
  antigravity: false, starredModels: [],
  navigationOrder: Object.keys(navigationButtons) as NavigationButton[], hiddenNavigation: [],
  theme: 'system', palette: defaultTheme, fontSize: 'default', compact: false, reduceMotion: false, sidebarLayout: 'sections',
  previewDraftTitle: true, recentLimit: 3, sessionScope: 'tree', showUnread: true, sessionSort: 'activity', rosterSort: 'default', groupByFolder: false, sessionPreview: false,
  sound: true, soundVolume: 60, completionSound: 'pearl', startNewSession: false, showStarters: true, defaultContextMode: 'standard', sendShortcut: 'enter', busySendBehavior: 'queue', portrait: '',
}

const storageKey = 'cete.workbench.preferences.v1'
const listeners = new Set<() => void>()

function read(): WorkbenchPreferences {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) || '{}')
    const values = { ...defaults }
    // Earlier versions only had a switch for its limits.
    values.antigravity = (stored.antigravity ?? stored.antigravityUsage) === true
    if (Array.isArray(stored.starredModels)) values.starredModels = stored.starredModels.filter((key: unknown) => typeof key === 'string')
    for (const key of ['compact', 'reduceMotion', 'previewDraftTitle', 'showUnread', 'startNewSession', 'showStarters', 'groupByFolder', 'sessionPreview', 'sound'] as const) {
      if (typeof stored[key] === 'boolean') values[key] = stored[key]
    }
    if (['light', 'dark'].includes(stored.theme)) values.theme = stored.theme
    if (String(stored.buttonOrder) !== formerOrder) values.buttonOrder = orderedButtons(stored.buttonOrder, defaults.buttonOrder)
    values.hiddenButtons = knownButtons(stored.hiddenButtons, defaults.buttonOrder)
    values.navigationOrder = orderedButtons(stored.navigationOrder, defaults.navigationOrder)
    values.hiddenNavigation = knownButtons(stored.hiddenNavigation, defaults.navigationOrder)
    if (Number.isFinite(stored.soundVolume)) values.soundVolume = Math.min(100, Math.max(0, stored.soundVolume))
    values.completionSound = storedChoice(completionSounds, stored.completionSound) ?? defaults.completionSound
    if (isPaletteId(stored.palette)) values.palette = stored.palette
    if (['small', 'large'].includes(stored.fontSize)) values.fontSize = stored.fontSize
    values.sidebarLayout = storedChoice(sidebarLayouts, stored.sidebarLayout) ?? defaults.sidebarLayout
    values.recentLimit = storedChoice(recentSessionLimits, stored.recentLimit) ?? defaults.recentLimit
    values.sessionScope = storedChoice(sessionScopes, stored.sessionScope) ?? defaults.sessionScope
    values.sessionSort = storedChoice(sessionSorts, stored.sessionSort) ?? defaults.sessionSort
    values.rosterSort = storedChoice(rosterSorts, stored.rosterSort) ?? defaults.rosterSort
    if (stored.defaultContextMode === 'clean') values.defaultContextMode = 'clean'
    if (typeof stored.portrait === 'string') values.portrait = stored.portrait
    if (stored.sendShortcut === 'modifier') values.sendShortcut = 'modifier'
    if (stored.busySendBehavior === 'interrupt') values.busySendBehavior = 'interrupt'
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

/** The current values, for code outside a component. */
export function workbenchPreferences(): Readonly<WorkbenchPreferences> { return snapshot }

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
