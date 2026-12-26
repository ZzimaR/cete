import { menuHighlight } from './menuHighlight.ts'
import { t } from './i18n.ts'
import { useLayoutEffect, useRef } from 'react'
import type { WorkspaceTool } from './WorkspaceTools.tsx'
import { Icon } from './icons.tsx'

export type MainView = 'guide' | 'chat' | 'memory' | 'skills' | 'tasks' | 'usage'

type Props = {
  canStart: boolean
  onStart: () => void
  onFind: () => void
  onMarket: () => void
  onAgent: () => void
  onTeam: () => void
  assistantActive: boolean
  assistantMissing: boolean
  openingAssistant: boolean
  openAssistantChat: () => Promise<void>
  mainView: MainView
  setMainView: (view: MainView) => void
  workspaceTool: WorkspaceTool | null
  /** Approvals and unseen failures. These outrank ordinary notifications. */
  needCount?: number
  unreadInboxCount?: number
  activeTasksCount?: number
}

export function WorkspaceNav({ canStart, onStart, onFind, onMarket, onAgent, onTeam, assistantActive, assistantMissing, openingAssistant, openAssistantChat, mainView, setMainView, workspaceTool, needCount = 0, unreadInboxCount = 0, activeTasksCount = 0 }: Props) {
  const more = useRef<HTMLDetailsElement>(null)
  const moreTrigger = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const details = more.current
    const sidebar = details?.closest('.cete_sidebar')
    if (!details || !sidebar) return
    const fit = () => {
      if (!details.open) return
      const bottom = Math.min(window.innerHeight, sidebar.getBoundingClientRect().bottom)
      const available = bottom - details.getBoundingClientRect().bottom - 16
      details.style.setProperty('--cete-menu-height', Math.max(0, available) + 'px')
    }
    const resize = new ResizeObserver(fit)
    resize.observe(sidebar)
    resize.observe(details)
    details.addEventListener('toggle', fit)
    return () => { resize.disconnect(); details.removeEventListener('toggle', fit) }
  }, [])
  return (
    <nav className="cete_workspace_nav" aria-label={t("Cete 工作台")}>
      <button type="button" className="cete_session_launch" disabled={!canStart} onClick={onStart}>
        <Icon name="dshEdit" size={16} />{t("新会话")}
      </button>
      <button type="button" className="cete_nav_search" disabled={!canStart} onClick={onFind}
        aria-label={t("查找会话")} title={t("查找会话和历史消息")}><Icon name="search" size={16} /></button>
      <button type="button" className="cete_dock_btn" onClick={onMarket}><Icon name="fish" size={18} />{t("鱼才码头")}</button>
      <button
        type="button"
        className="cete_nav_search"
        data-memory=""
        aria-label={t("记忆中心")}
        title={t("记忆中心")}
        data-active={mainView === 'memory' && !workspaceTool}
        onClick={() => setMainView(mainView === 'memory' ? 'chat' : 'memory')}
      >
        <Icon name="brain" size={16} />
      </button>
      <button
        type="button"
        aria-label={t("任务与收件箱")}
        title={needCount > 0 ? t("任务与收件箱（{count} 项需要你处理）", { count: needCount }) : unreadInboxCount > 0 ? t("任务与收件箱（{count} 条未读）", { count: unreadInboxCount }) : activeTasksCount > 0 ? t("任务与收件箱（{count} 个后台任务运行中）", { count: activeTasksCount }) : t("任务与收件箱")}
        className="cete_nav_inbox_btn"
        data-active={mainView === 'tasks' && !workspaceTool}
        onClick={() => setMainView(mainView === 'tasks' ? 'chat' : 'tasks')}
      >
        <Icon name="mail" size={16} /><span className="cete_nav_label">{t("收件箱")}</span>
        {needCount > 0 ? (
          <span className="cete_nav_badge cete_nav_badge_need">{needCount > 99 ? '99+' : needCount}</span>
        ) : unreadInboxCount > 0 ? (
          <span className="cete_nav_badge">{unreadInboxCount > 99 ? '99+' : unreadInboxCount}</span>
        ) : activeTasksCount > 0 ? (
          <span className="cete_nav_badge cete_nav_badge_run">{activeTasksCount}</span>
        ) : null}
      </button>
      <details
        className="cete_workspace_more"
        ref={more}
        onBlur={event => {
          if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false
        }}
        onKeyDown={event => {
          if (event.key !== 'Escape' || !event.currentTarget.open) return
          event.stopPropagation()
          event.currentTarget.open = false
          moreTrigger.current?.focus()
        }}
      >
        <summary ref={moreTrigger} aria-label={t("更多工作台工具")} title={t("更多工作台工具")}>
          <Icon name="more" size={16} />
        </summary>
        <div className="cete_pop_menu cete_tracking" {...menuHighlight} onClick={event => {
          if (more.current && (event.target as HTMLElement).closest('button')) {
            moreTrigger.current?.focus({ preventScroll: true })
            more.current.open = false
          }
        }}>
          <button type="button" className="cete_new_btn" onClick={onAgent}><Icon name="user" size={15} />{t("新建智能体")}</button>
          <button type="button" className="cete_team_btn" onClick={onTeam}><Icon name="users" size={15} />{t("组建团队")}</button>
          <hr />
          <button
            type="button"
            aria-label={t("技能中心")}
            title={t("技能中心")}
            data-active={mainView === 'skills' && !workspaceTool}
            onClick={() => setMainView(mainView === 'skills' ? 'chat' : 'skills')}
          >
            <Icon name="layers" size={15} /><span>{t("技能")}</span>
          </button>
          <button
            type="button"
            aria-label={assistantMissing ? t("创建 Cete 管家") : t("Cete 管家 · 对话创建")}
            title={assistantMissing ? t("创建新的 Cete 管家") : t("Cete 管家（对话创建智能体与群聊）")}
            data-active={mainView === 'chat' && assistantActive && !workspaceTool}
            disabled={openingAssistant}
            onClick={() => void openAssistantChat()}
          >
            <Icon name={assistantMissing ? 'plus' : 'sparkle'} size={15} />
            <span>{t("管家")}</span>
          </button>
        </div>
      </details>
    </nav>
  )
}
