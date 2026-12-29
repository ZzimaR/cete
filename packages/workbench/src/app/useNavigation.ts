import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import type { PluginTab } from '../features/plugins/PluginCenter.tsx'
import type { SettingsSection } from '../features/settings/ConfigPage.tsx'
import type { TaskView } from '../features/tasks/TasksInboxPanel.tsx'
import type { MainView } from './WorkspaceNav.tsx'
import type { PageGuard } from '../components/ui/useDiscardGuard.tsx'
import type { AgentTab } from '../features/agents/AgentPage.tsx'
import type { EditorMode } from '../features/agents/BotEditorModal.tsx'

/** Keep return destinations and unsaved-edit guards on every page transition. */
export function useNavigation(shell: RefObject<HTMLDivElement | null>, closePanels: () => void) {
  const taskView = useRef<TaskView>({ tab: 'inbox', filter: 'all', scroll: 0 })
  const [inboxRequest, setInboxRequest] = useState<{ id?: string }>()
  const [mainView, changeView] = useState<MainView>('chat')
  useEffect(() => { if (mainView !== 'tasks') setInboxRequest(undefined) }, [mainView])
  // Set while the page is open. They ask before dropping unsaved changes, then retry the navigation.
  const memoryCloseGuard = useRef<PageGuard>(undefined)
  const agentCloseGuard = useRef<PageGuard>(undefined)
  const setMainView = useCallback((next: MainView, retry?: () => void): boolean => {
    const again = retry ?? (() => setMainView(next))
    if (next !== 'memory' && memoryCloseGuard.current && !memoryCloseGuard.current(again)) return false
    if (agentCloseGuard.current && !agentCloseGuard.current(again)) return false
    changeView(next)
    return true
  }, [])
  const [editorMode, openEditor] = useState<EditorMode>({ open: false })
  // An existing agent has a page of its own. New agents and rooms use the dialog.
  const [agentPage, setAgentPage] = useState<{ id: string; tab: AgentTab; revision: number; from: MainView }>()
  const [settingsSection, setSettingsSection] = useState<SettingsSection>()

  // Every full page opens the same way. Leaving is the sidebar's job, or Escape.
  const openPage = useCallback((view: MainView): boolean => {
    if (!setMainView(view)) return false
    closePanels()
    return true
  }, [setMainView, closePanels])
  const [pluginTab, setPluginTab] = useState<{ tab: PluginTab; revision: number }>({ tab: 'installed', revision: 0 })
  const openPlugins = useCallback((tab: PluginTab = 'installed') => {
    if (openPage('plugins')) setPluginTab(previous => ({ tab, revision: previous.revision + 1 }))
  }, [openPage])
  const openAgent = useCallback((id: string, tab: AgentTab = 'overview') => {
    if (mainView === 'agent' && agentPage?.id === id) return setAgentPage({ ...agentPage, tab })
    const show = () => {
      if (!setMainView('agent', show)) return
      closePanels()
      setAgentPage(previous => ({ id, tab, revision: 0, from: mainView === 'agent' ? previous?.from ?? 'chat' : mainView }))
    }
    show()
  }, [mainView, agentPage, setMainView, closePanels])
  const setEditorMode = useCallback((next: EditorMode) => {
    if (!next.open || next.target?.kind !== 'bot') return openEditor(next)
    openAgent(next.target.id, next.memory ? 'memory' : next.permissions || next.workspace ? 'files' : next.openModel ? 'instructions' : 'overview')
  }, [openAgent])
  // Settings replace the whole workbench. Going back returns to the page they were opened from.
  const beforeSettings = useRef<MainView>('chat')
  const openSettings = useCallback((section?: SettingsSection) => {
    const from = mainView
    if (!openPage('settings')) return
    if (from !== 'settings') beforeSettings.current = from
    setSettingsSection(section)
  }, [mainView, openPage])
  const closeSettings = useCallback(() => {
    if (!setMainView(beforeSettings.current)) return
    requestAnimationFrame(() => shell.current?.querySelector<HTMLElement>('.cete_viewer')?.focus({ preventScroll: true }))
  }, [setMainView, shell])
  const openTasks = (view: Partial<TaskView> = {}) => {
    taskView.current = { tab: 'inbox', filter: 'all', scroll: 0, ...view }
    return openPage('tasks')
  }

  useEffect(() => window.ceteDesktop.onOpenSettings(() => openSettings()), [openSettings])

  return {
    mainView, setMainView, openPage, memoryCloseGuard,
    agentPage, setAgentPage, agentCloseGuard, openAgent, editorMode, setEditorMode,
    settingsSection, openSettings, closeSettings, pluginTab, openPlugins,
    taskView, inboxRequest, setInboxRequest, openTasks,
  }
}
