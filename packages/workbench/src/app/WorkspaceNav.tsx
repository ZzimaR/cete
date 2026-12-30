import { useState, type ReactNode } from 'react'
import { t } from '../i18n/index.ts'
import { Dialog, DialogHead } from '../components/ui/Dialog.tsx'
import { Icon } from '../components/ui/icons.tsx'
import { MenuButton, MenuItem } from '../components/ui/Menu.tsx'
import { withKeys } from '../components/ui/shortcuts.ts'
import { buttonIcons, navigationButtons, useWorkbenchPreferences, type NavigationButton } from '../preferences/workbenchPreferences.ts'
import { SidebarButtonOptions } from '../features/settings/WorkbenchOptions.tsx'

export type MainView = 'guide' | 'chat' | 'memory' | 'plugins' | 'tasks' | 'settings' | 'agent'

type Props = {
  canStart: boolean
  onStart: () => void
  onFind: () => void
  onMarket: () => void
  children: (navigation: ReactNode, customize: () => void) => ReactNode
  mainView: MainView
  setMainView: (view: MainView) => void
  /** Approvals and unseen failures. These outrank ordinary notifications. */
  needCount?: number
  unreadInboxCount?: number
  activeTasksCount?: number
}

export function WorkspaceNav({ canStart, onStart, onFind, onMarket, children, mainView, setMainView, needCount = 0, unreadInboxCount = 0, activeTasksCount = 0 }: Props) {
  const { navigationOrder, hiddenNavigation } = useWorkbenchPreferences()
  const [customizing, setCustomizing] = useState(false)
  const onCustomize = () => setCustomizing(true)
  const close = () => setCustomizing(false)
  const visible = navigationOrder.filter(id => !hiddenNavigation.includes(id))
  const hidden = navigationOrder.filter(id => hiddenNavigation.includes(id))
  const open = (view: MainView) => setMainView(mainView === view ? 'chat' : view)
  const actions: Record<NavigationButton, () => void> = {
    new: onStart, search: onFind, dock: onMarket, inbox: () => open('tasks'),
    memory: () => open('memory'), plugins: () => open('plugins'),
  }
  const isUtility = (id: NavigationButton) => id === 'new' || id === 'search'
  const disabled = (id: NavigationButton) => isUtility(id) && !canStart
  const page = (view: MainView) => ({
    type: 'button' as const,
    'data-active': mainView === view,
    'aria-current': mainView === view ? 'page' as const : undefined,
  })
  const inbox = needCount > 0 ? t("Tasks and Inbox ({count} need you)", { count: needCount })
    : unreadInboxCount > 0 ? t("Tasks and Inbox ({count} unread)", { count: unreadInboxCount })
    : activeTasksCount > 0 ? t("Tasks and Inbox ({count} active)", { count: activeTasksCount }) : t("Tasks and Inbox")
  const badges = (needCount > 0 || unreadInboxCount > 0 || activeTasksCount > 0) && <span className="cete_nav_badges" aria-hidden="true">
    {activeTasksCount > 0 && <span className="cete_nav_live_dot" />}
    {needCount > 0 && <span className="cete_nav_badge cete_nav_badge_need">{needCount > 99 ? '99+' : needCount}</span>}
    {unreadInboxCount > 0 && <span className="cete_nav_badge">{unreadInboxCount > 99 ? '99+' : unreadInboxCount}</span>}
    {!needCount && !unreadInboxCount && activeTasksCount > 0 && <span className="cete_nav_badge cete_nav_badge_run">{activeTasksCount}</span>}
  </span>
  const navigation = <nav className="cete_workspace_nav" aria-label={t("Cete workbench")}>
    {visible.map((id, idx) => {
      const label = t(navigationButtons[id])
      const groupBreak = idx > 0 && isUtility(visible[idx - 1]!) !== isUtility(id)
      const action = { 'data-group-break': groupBreak || undefined, onClick: actions[id], disabled: disabled(id) }
      if (id === 'new') return <button key={id} type="button" className="cete_session_launch" {...action}
        title={withKeys(label, 'new')}>
        <Icon name={buttonIcons[id]} size={16} />{label}
      </button>
      if (id === 'search') return <button key={id} type="button" className="cete_nav_search" {...action}
        aria-label={label} title={withKeys(t("Find agents, sessions and messages"), 'find')}>
        <Icon name={buttonIcons[id]} size={16} />{label}
      </button>
      if (id === 'inbox') return <button key={id} {...page('tasks')} {...action} className="cete_nav_inbox_btn" aria-label={t("Tasks and Inbox")} title={inbox}>
        <Icon name={buttonIcons[id]} size={16} />{label}{badges}
      </button>
      if (id === 'dock') return <button key={id} type="button" className="cete_dock_btn" {...action} aria-haspopup="dialog">
        <Icon name={buttonIcons[id]} size={18} />{label}<small>{t("Crew and hiring")}</small>
      </button>
      return <button key={id} {...page(id)} {...action} data-page={id}><Icon name={buttonIcons[id]} size={16} />{label}</button>
    })}
    <MenuButton label={t("More navigation")} text={t("nav::More")} className="cete_nav_more" menuClass="cete_nav_overflow" align="start"
      face={<><Icon name="more" size={16} /><span>{t("nav::More")}</span>{hidden.includes('inbox') && badges}</>}>
      {() => <>
        {hidden.map(id => <MenuItem key={id} icon={buttonIcons[id]} disabled={disabled(id)} onClick={actions[id]}
          hint={id === 'inbox' && badges ? inbox : undefined}>{t(navigationButtons[id])}</MenuItem>)}
        {hidden.length > 0 && <hr />}
        <MenuItem icon="settings" onClick={onCustomize}>{t("Customize sidebar")}</MenuItem>
      </>}
    </MenuButton>
  </nav>
  return <>
    {children(navigation, onCustomize)}
    {customizing && <Dialog className="cete_sidebar_options" label={t("Customize sidebar")} onClose={close}>
      <DialogHead title={t("Customize sidebar")} onClose={close} />
      <div className="cete_modal_body"><SidebarButtonOptions /></div>
    </Dialog>}
  </>
}
