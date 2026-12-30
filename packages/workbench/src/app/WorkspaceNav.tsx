import { t } from '../i18n/index.ts'
import { Icon } from '../components/ui/icons.tsx'
import { withKeys } from '../components/ui/shortcuts.ts'
import { buttonIcons, navigationButtons, useWorkbenchPreferences } from '../preferences/workbenchPreferences.ts'

export type MainView = 'guide' | 'chat' | 'memory' | 'plugins' | 'tasks' | 'settings' | 'agent'

type Props = {
  canStart: boolean
  onStart: () => void
  onFind: () => void
  onMarket: () => void
  mainView: MainView
  setMainView: (view: MainView) => void
  /** Approvals and unseen failures. These outrank ordinary notifications. */
  needCount?: number
  unreadInboxCount?: number
  activeTasksCount?: number
}

export function WorkspaceNav({ canStart, onStart, onFind, onMarket, mainView, setMainView, needCount = 0, unreadInboxCount = 0, activeTasksCount = 0 }: Props) {
  const { navigationOrder, hiddenNavigation } = useWorkbenchPreferences()
  const visible = navigationOrder.filter(id => !hiddenNavigation.includes(id))
  if (!visible.length) return null
  const page = (view: MainView) => ({
    type: 'button' as const,
    'data-active': mainView === view,
    'aria-current': mainView === view ? 'page' as const : undefined,
    onClick: () => setMainView(mainView === view ? 'chat' : view),
  })
  const inbox = needCount > 0 ? t("Tasks and Inbox ({count} need you)", { count: needCount })
    : unreadInboxCount > 0 ? t("Tasks and Inbox ({count} unread)", { count: unreadInboxCount })
    : activeTasksCount > 0 ? t("Tasks and Inbox ({count} active)", { count: activeTasksCount }) : t("Tasks and Inbox")
  return <nav className="cete_workspace_nav" aria-label={t("Cete workbench")}>
    {visible.map((id, idx) => {
      const label = t(navigationButtons[id])
      const prev = visible[idx - 1]
      const isUtility = (k: string) => k === 'new' || k === 'search'
      const groupBreak = idx > 0 && isUtility(prev!) !== isUtility(id)
      const breakAttr = groupBreak ? { 'data-group-break': 'true' as const } : {}
      if (id === 'new') return <button key={id} type="button" className="cete_session_launch" {...breakAttr} disabled={!canStart} onClick={onStart}
        title={withKeys(label, 'new')}>
        <Icon name={buttonIcons[id]} size={16} />{label}
      </button>
      if (id === 'search') return <button key={id} type="button" className="cete_nav_search" {...breakAttr} disabled={!canStart} onClick={onFind}
        aria-label={label} title={withKeys(t("Find agents, sessions and messages"), 'find')}>
        <Icon name={buttonIcons[id]} size={16} />{label}
      </button>
      if (id === 'inbox') return <button key={id} {...page('tasks')} {...breakAttr} className="cete_nav_inbox_btn" aria-label={t("Tasks and Inbox")} title={inbox}>
        <Icon name={buttonIcons[id]} size={16} />{label}
        {(needCount > 0 || unreadInboxCount > 0 || activeTasksCount > 0) && <span className="cete_nav_badges">
          {activeTasksCount > 0 && <span className="cete_nav_live_dot" aria-hidden="true" />}
          {needCount > 0 && <span className="cete_nav_badge cete_nav_badge_need">{needCount > 99 ? '99+' : needCount}</span>}
          {unreadInboxCount > 0 && <span className="cete_nav_badge">{unreadInboxCount > 99 ? '99+' : unreadInboxCount}</span>}
          {!needCount && !unreadInboxCount && activeTasksCount > 0 && <span className="cete_nav_badge cete_nav_badge_run">{activeTasksCount}</span>}
        </span>}
      </button>
      if (id === 'dock') return <button key={id} type="button" className="cete_dock_btn" {...breakAttr} aria-haspopup="dialog" onClick={onMarket}>
        <Icon name={buttonIcons[id]} size={18} />{label}<small>{t("Crew and hiring")}</small>
      </button>
      return <button key={id} {...page(id)} {...breakAttr} data-page={id}><Icon name={buttonIcons[id]} size={16} />{label}</button>
    })}
  </nav>
}
