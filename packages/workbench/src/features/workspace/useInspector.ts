import { createContext, useLayoutEffect, useMemo, useState } from 'react'
import type { Icon } from '../../components/ui/icons.tsx'
import type { Selection } from '../../components/markdown/WorkspaceLink.tsx'
import { t } from '../../i18n/index.ts'
import { panelEntry, panelKey, rememberPanel } from './panelHistory.ts'

export interface SandboxAppSpec {
  serverId: string
  tool: string
  uri: string
  title?: string
  toolInput?: Record<string, unknown>
  toolResult?: string
}

export const OpenSandboxApp = createContext<((spec: SandboxAppSpec) => void) | undefined>(undefined)

export type RoomView = 'overview' | 'flow' | 'results'
type ListedSection = RoomView | 'activity' | 'files' | 'review' | 'commands' | 'tasks' | 'question' | 'terminal' | 'browser'
export type Section = ListedSection | 'preview' | 'app' | 'report'
export type Inspector = ReturnType<typeof useInspector>

export interface PanelTab {
  id: string
  section: Section
  file?: Selection
  reportId?: string
  terminal?: { line?: number }
  app?: SandboxAppSpec
  /** The page a browser tab shows, so it can be opened again. */
  url?: string
  title?: string
}
interface PanelState {
  open: boolean
  wide: boolean
  width?: number
  tabs: PanelTab[]
  /** Tabs in the order they were last looked at. The last one is showing. */
  recent: string[]
  /** The list was passed on the way in, so closing the last tab goes back to it. */
  listed: boolean
}

const empty: PanelState = { open: false, wide: false, tabs: [], recent: [], listed: false }
export const panelWidth = { min: 32, max: 68, initial: 48 }
const roomViews: readonly Section[] = ['overview', 'flow', 'results']
export const isRoomView = (section?: Section | 'list'): section is RoomView => roomViews.includes(section as Section)

type IconName = React.ComponentProps<typeof Icon>['name']
export function sectionInfo(room: boolean, reopen = false): { id: ListedSection; icon: IconName; label: string; hint: string }[] {
  return [
    ...(room ? [
      { id: 'overview' as const, icon: 'grid' as const, label: t("Overview"), hint: t("Shared notes, workspace and members") },
      { id: 'flow' as const, icon: 'relay' as const, label: t("Flow"), hint: t("Who is doing what, and who comes next") },
      { id: 'results' as const, icon: 'layers' as const, label: t("Results"), hint: t("Delivered work and its checks") },
    ] : []),
    { id: 'files', icon: 'folder', label: t("Files"), hint: t("Browse and preview the working folder") },
    { id: 'review', icon: 'gitBranch', label: t("panel::Review"), hint: t("Changes from this turn, or against HEAD") },
    { id: 'terminal', icon: 'terminal', label: reopen ? t("Reopen terminal") : t("Terminal"),
      hint: reopen ? t("Start a new shell in the same working folder. No commands are replayed.") : t("Run your own commands in the working folder") },
    { id: 'browser', icon: 'globe', label: t("Browser"), hint: t("Open a website or a local preview") },
    { id: 'tasks', icon: 'plan', label: t("panel::Tasks"), hint: t("Background tasks and subagents") },
    { id: 'question', icon: 'chat', label: t("Ask"), hint: t("Ask on the side without interrupting the chat") },
    { id: 'commands', icon: 'history', label: t("Command log"), hint: t("Commands agents ran, and their output") },
    ...(room ? [] : [{ id: 'activity' as const, icon: 'users' as const, label: t("Activity"), hint: t("Exchanges with other agents") }]),
  ]
}

const sameFile = (a: Selection, b: Selection) => a.room === b.room && a.taskId === b.taskId && a.change?.id === b.change?.id
  && a.sessionId === b.sessionId && a.root === b.root && a.file === b.file

// Keep paths, web addresses, titles, shell handles and plugin data out of layout records.
// A file preview can resume in Files. A shell or plugin must be started explicitly.
function layoutTab(tab: PanelTab) {
  switch (tab.section) {
    case 'report': return tab.id
    case 'preview': return 'files'
    case 'terminal': case 'app': return undefined
    default: return tab.section
  }
}

function saveLayout(owner: string, state: PanelState) {
  const { open, wide, width, listed } = state
  const order = new Map(state.tabs.map(tab => [tab.id, layoutTab(tab)]))
  const tabs = [...new Set([...order.values()].filter((id): id is string => !!id))]
  const active = state.recent.map(id => order.get(id)).findLast(Boolean)
  rememberPanel(panelKey('layout', owner), { layout: { open, wide, width, listed, tabs, active } })
}

function restoreLayout(owner: string, room: boolean): PanelState {
  const saved = panelEntry(panelKey('layout', owner)).layout
  if (!saved) return empty
  const choices = sectionInfo(room)
  const tabs: PanelTab[] = []
  for (const id of new Set(saved.tabs)) {
    if (room && /^report-[\w-]{1,128}$/.test(id)) {
      tabs.push({ id, section: 'report', reportId: id.slice('report-'.length) })
      continue
    }
    const section = choices.find(item => item.id === id)?.id
    if (!section || section === 'terminal') continue
    tabs.push({ id: owner + '/' + id, section })
  }
  const current = tabs.find(tab => layoutTab(tab) === saved.active)
  const recent = tabs.filter(tab => tab !== current).map(tab => tab.id)
  if (current) recent.push(current.id)
  const width = saved.width && saved.width >= panelWidth.min && saved.width <= panelWidth.max ? saved.width : undefined
  return { open: saved.open, wide: saved.open && saved.wide, width, tabs, recent, listed: saved.listed || !tabs.length }
}

const ownerOf = (key: string, room: boolean) => (room ? 'room:' : 'bot:') + key

/** Session switches only select an owner. Only panel actions change that owner's layout. */
export function useInspector(key: string, room: boolean, visible: boolean) {
  // A room-only tab must never render against a direct chat's section list, even for one frame.
  const [panels, setPanels] = useState(() => ({ byOwner: new Map<string, PanelState>(), changed: '' }))
  const owner = ownerOf(key, room)
  const initial = useMemo(() => restoreLayout(owner, room), [owner, room])
  const state = panels.byOwner.get(owner) ?? initial
  useLayoutEffect(() => {
    if (panels.changed) saveLayout(panels.changed, panels.byOwner.get(panels.changed)!)
  }, [panels])

  const current = state.tabs.find(tab => tab.id === state.recent.at(-1))
  /** Undefined while closed. An open panel without a tab shows the list. */
  const section: Section | 'list' | undefined = visible && state.open ? current?.section ?? 'list' : undefined
  const roomTab = state.recent.findLast(id => isRoomView(state.tabs.find(tab => tab.id === id)?.section))

  const actions = useMemo(() => {
    const setState = (update: (previous: PanelState) => PanelState) => setPanels(all => {
      const previous = all.byOwner.get(owner) ?? initial
      const next = update(previous)
      return next === previous ? all : { byOwner: new Map(all.byOwner).set(owner, next), changed: owner }
    })
    const show = (previous: PanelState, tab: PanelTab): PanelState => ({
      ...previous, open: true, recent: [...previous.recent.filter(id => id !== tab.id), tab.id],
      tabs: previous.tabs.some(item => item.id === tab.id) ? previous.tabs.map(item => item.id === tab.id ? tab : item) : [...previous.tabs, tab],
    })
    return {
      // Adding the same built-in team again can reuse its original identifier.
      forget: (keys: string[], isRoom: boolean) => {
        const removed = keys.map(id => ownerOf(id, isRoom))
        for (const id of removed) {
          rememberPanel(panelKey('layout', id))
          rememberPanel(panelKey('page', id))
        }
        setPanels(all => {
          const byOwner = new Map(all.byOwner)
          for (const id of removed) byOwner.delete(id)
          return { byOwner, changed: '' }
        })
      },
      close: () => setState(previous => previous.open ? { ...previous, open: false, wide: false, listed: false } : previous),
      toggle: () => setState(previous => previous.open ? { ...previous, open: false, wide: false, listed: false }
        : { ...previous, open: true, listed: !previous.tabs.length }),
      setWide: (wide: boolean) => setState(previous => ({ ...previous, wide })),
      setWidth: (width: number) => setState(previous => ({ ...previous, width })),
      activate: (id: string) => setState(previous => ({ ...previous, recent: [...previous.recent.filter(item => item !== id), id] })),
      /** Opens a section, or shows it when it is open already. Another terminal or page is asked for with `more`. */
      select: (next: ListedSection, more = false) => setState(previous => {
        if (!sectionInfo(room).some(item => item.id === next)) return previous
        const open = previous.tabs.findLast(tab => tab.section === next)
        return show(previous, open && !more ? open : { id: next + '-' + crypto.randomUUID(), section: next,
          terminal: next === 'terminal' ? {} : undefined })
      }),
      openFile: (file: Selection) => setState(previous => {
        const open = previous.tabs.find(tab => tab.file && sameFile(tab.file, file))
        return show(previous, { id: open?.id ?? 'preview-' + crypto.randomUUID(), section: 'preview', file })
      }),
      openReport: (reportId: string, title: string) => setState(previous =>
        show(previous, { id: 'report-' + reportId, section: 'report', reportId, title })),
      openApp: (app: SandboxAppSpec) => setState(previous => {
        const open = previous.tabs.find(tab => tab.app && tab.app.serverId === app.serverId && tab.app.uri === app.uri)
        return show(previous, { id: open?.id ?? 'app-' + crypto.randomUUID(), section: 'app', app, title: app.title || app.tool })
      }),
      update: (id: string, patch: Pick<PanelTab, 'url' | 'title'>) => setState(previous => ({
        ...previous, tabs: previous.tabs.map(tab => tab.id === id ? { ...tab, ...patch } : tab),
      })),
      closeTab: (id: string) => setState(previous => {
        const tabs = previous.tabs.filter(tab => tab.id !== id)
        const open = tabs.length > 0 || previous.listed
        return { ...previous, tabs, recent: previous.recent.filter(item => item !== id), open, wide: open && previous.wide }
      }),
    }
  }, [owner, room, initial])

  const layout = !section ? 'closed' as const : state.wide ? 'wide' as const : 'split' as const
  return { ...actions, ...state, owner, current, section, room, layout,
    /** The room section to keep ready behind a file or another tab. */
    roomView: section ? state.tabs.find(tab => tab.id === roomTab)?.section as RoomView | undefined : undefined }
}
