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
  const inbox = needCount > 0 ? t("任务与收件箱（{count} 项需要你处理）", { count: needCount })
    : unreadInboxCount > 0 ? t("任务与收件箱（{count} 条未读）", { count: unreadInboxCount })
    : activeTasksCount > 0 ? t("任务与收件箱（{count} 个后台任务运行中）", { count: activeTasksCount }) : t("任务与收件箱")
  return <nav className="cete_workspace_nav" aria-label={t("Cete 工作台")}>
    {visible.map(id => {
      const label = t(navigationButtons[id])
      if (id === 'new') return <button key={id} type="button" className="cete_session_launch" disabled={!canStart} onClick={onStart}
        title={withKeys(label, 'new')}>
        <Icon name={buttonIcons[id]} size={16} />{label}
      </button>
      if (id === 'search') return <button key={id} type="button" className="cete_nav_search" disabled={!canStart} onClick={onFind}
        aria-label={label} title={withKeys(t("查找智能体、会话和历史消息"), 'find')}>
        <Icon name={buttonIcons[id]} size={16} />{label}
      </button>
      if (id === 'inbox') return <button key={id} {...page('tasks')} className="cete_nav_inbox_btn" aria-label={t("任务与收件箱")} title={inbox}>
        <Icon name={buttonIcons[id]} size={16} />{label}
        {needCount > 0 ? (
          <span className="cete_nav_badge cete_nav_badge_need">{needCount > 99 ? '99+' : needCount}</span>
        ) : unreadInboxCount > 0 ? (
          <span className="cete_nav_badge">{unreadInboxCount > 99 ? '99+' : unreadInboxCount}</span>
        ) : activeTasksCount > 0 ? (
          <span className="cete_nav_badge cete_nav_badge_run">{activeTasksCount}</span>
        ) : null}
      </button>
      if (id === 'dock') return <button key={id} type="button" className="cete_dock_btn" aria-haspopup="dialog" onClick={onMarket}>
        <Icon name={buttonIcons[id]} size={18} />{label}<small>{t("智能体与招募")}</small>
      </button>
      return <button key={id} {...page(id)} data-page={id}><Icon name={buttonIcons[id]} size={16} />{label}</button>
    })}
  </nav>
}
