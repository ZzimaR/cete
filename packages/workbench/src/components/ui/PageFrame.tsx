import { createContext, useContext, type ReactNode } from 'react'
import { t } from '../../i18n/index.ts'
import { Icon } from './icons.tsx'

/** Sidebar state for pages, so every page can offer the way back when the sidebar is hidden. */
export const PageChrome = createContext<{ sidebarOpen: boolean; hasUnread: boolean; openSidebar: () => void } | undefined>(undefined)

/** The one title bar shared by every full page. The sidebar handles leaving, so there is no close button. */
export function PageHeader({ icon, lead, title, subtitle, bottomBar, children }: {
  icon?: React.ComponentProps<typeof Icon>['name']
  /** Shown before the title in place of an icon. */
  lead?: ReactNode
  title: string
  subtitle?: string
  bottomBar?: ReactNode
  children?: ReactNode
}) {
  const chrome = useContext(PageChrome)
  return <div className="cete_page_chrome">
    <header className="cete_header cete_page_head" data-window-drag="">
      <div className="cete_header_left" data-window-drag-controls="">
        {chrome && !chrome.sidebarOpen && (
          <button type="button" className="cete_icon_btn" title={t("Expand sidebar")} aria-label={t("Expand sidebar")} onClick={chrome.openSidebar}>
            <Icon name="sidebar" size={16} />
            {chrome.hasUnread && <span className="cete_unread cete_nav_unread" role="img" aria-label={t("Unread messages")} />}
          </button>
        )}
        {lead}
        <div className="cete_page_title_wrap">
          <h1 className="cete_page_title">{icon && <Icon name={icon} size={17} />}<span>{title}</span></h1>
          {subtitle && <small className="cete_page_subtitle">{subtitle}</small>}
        </div>
      </div>
      {children && <div className="cete_header_actions cete_page_actions" data-window-drag-controls="">{children}</div>}
    </header>
    {bottomBar && <div className="cete_page_subbar">{bottomBar}</div>}
  </div>
}
