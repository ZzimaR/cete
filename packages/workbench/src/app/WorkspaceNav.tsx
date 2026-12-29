import { t } from '../i18n/index.ts'
import { Icon } from '../components/ui/icons.tsx'
import { withKeys } from '../components/ui/shortcuts.ts'
import { updatePreferences, useWorkbenchPreferences } from '../preferences/workbenchPreferences.ts'

export type MainView = 'guide' | 'chat' | 'memory' | 'skills' | 'plugins' | 'tasks' | 'settings' | 'agent'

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

const more = [['memory', 'brain', '记忆'], ['skills', 'layers', '技能']] as const

export function WorkspaceNav({ canStart, onStart, onFind, onMarket, mainView, setMainView, needCount = 0, unreadInboxCount = 0, activeTasksCount = 0 }: Props) {
  const { navExpanded } = useWorkbenchPreferences()
  const page = (view: MainView) => ({
    type: 'button' as const,
    'data-active': mainView === view,
    'aria-current': mainView === view ? 'page' as const : undefined,
    onClick: () => setMainView(mainView === view ? 'chat' : view),
  })
  const inbox = needCount > 0 ? t("任务与收件箱（{count} 项需要你处理）", { count: needCount })
    : unreadInboxCount > 0 ? t("任务与收件箱（{count} 条未读）", { count: unreadInboxCount })
    : activeTasksCount > 0 ? t("任务与收件箱（{count} 个后台任务运行中）", { count: activeTasksCount }) : t("任务与收件箱")
  return (
    <nav className="cete_workspace_nav" aria-label={t("Cete 工作台")}>
      <button type="button" className="cete_session_launch" disabled={!canStart} onClick={onStart}
        title={withKeys(t("新会话"), 'new')}>
        <Icon name="dshEdit" size={16} />{t("新会话")}
      </button>
      <button type="button" className="cete_nav_search" disabled={!canStart} onClick={onFind}
        aria-label={t("搜索")} title={withKeys(t("查找智能体、会话和历史消息"), 'find')}>
        <Icon name="search" size={16} />{t("搜索")}
      </button>
      <button {...page('tasks')} className="cete_nav_inbox_btn" aria-label={t("任务与收件箱")} title={inbox}>
        <Icon name="mail" size={16} />{t("收件箱")}
        {needCount > 0 ? (
          <span className="cete_nav_badge cete_nav_badge_need">{needCount > 99 ? '99+' : needCount}</span>
        ) : unreadInboxCount > 0 ? (
          <span className="cete_nav_badge">{unreadInboxCount > 99 ? '99+' : unreadInboxCount}</span>
        ) : activeTasksCount > 0 ? (
          <span className="cete_nav_badge cete_nav_badge_run">{activeTasksCount}</span>
        ) : null}
      </button>
      <button type="button" className="cete_dock_btn" aria-haspopup="dialog" onClick={onMarket}>
        <Icon name="fish" size={18} />{t("鱼才码头")}<small>{t("智能体与招募")}</small>
      </button>
      {window.ceteDesktop && <button {...page('plugins')} data-page="plugins"><Icon name="wrench" size={16} />{t("插件")}</button>}
      <button type="button" className="cete_nav_more" aria-expanded={navExpanded}
        onClick={() => updatePreferences({ navExpanded: !navExpanded })}>
        <Icon name="more" size={16} />{t("更多")}<Icon name={navExpanded ? 'chevronDown' : 'chevronRight'} size={13} />
      </button>
      {/* The page on screen keeps its row while the rest is folded away. */}
      {more.map(([view, icon, label]) => (navExpanded || mainView === view) &&
        <button key={view} {...page(view)} data-page={view}><Icon name={icon} size={16} />{t(label)}</button>)}
    </nav>
  )
}
