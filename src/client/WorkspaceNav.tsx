import { localize, t } from './i18n.ts'
import { useLayoutEffect, useRef } from 'react'
import type { WorkspaceTool } from './WorkspaceTools.tsx'
import { Icon } from './icons.tsx'

export type MainView = 'guide' | 'chat' | 'memory' | 'skills' | 'tasks' | 'usage'

type Props = {
  canStart: boolean
  onStart: () => void
  onFind: () => void
  onGuide: () => void
  onAgent: () => void
  onTeam: () => void
  assistantActive: boolean
  assistantMissing: boolean
  openingAssistant: boolean
  openAssistantChat: () => Promise<void>
  mainView: MainView
  setMainView: (view: MainView) => void
  workspaceTool: WorkspaceTool | null
  setWorkspaceTool: (tool: WorkspaceTool) => void
  unreadInboxCount?: number
  activeTasksCount?: number
}

const MORE_TOOLS = localize([
  { tool: 'schedule', label: t("定时任务"), icon: 'clock' },
  { tool: 'host', label: '宿主工具', icon: 'wrench' },
] as const)

export function WorkspaceNav({ canStart, onStart, onFind, onGuide, onAgent, onTeam, assistantActive, assistantMissing, openingAssistant, openAssistantChat, mainView, setMainView, workspaceTool, setWorkspaceTool, unreadInboxCount = 0, activeTasksCount = 0 }: Props) {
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
      <button type="button" disabled={!canStart} onClick={onFind}><Icon name="search" size={16} />{t("查找会话")}</button>
      <button
        type="button"
        data-memory=""
        aria-label={t("记忆中心")}
        title={t("记忆中心")}
        data-active={mainView === 'memory' && !workspaceTool}
        onClick={() => setMainView(mainView === 'memory' ? 'chat' : 'memory')}
      >
        <Icon name="brain" size={15} /><span className="cete_nav_label">{t("记忆")}</span>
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
          <Icon name="more" size={16} /><span className="cete_nav_label">{t("更多")}</span>
          {unreadInboxCount > 0 && <span className="cete_more_count">{unreadInboxCount > 99 ? '99+' : unreadInboxCount}</span>}
        </summary>
        <div className="cete_pop_menu" onClick={event => {
          if (more.current && (event.target as HTMLElement).closest('button')) {
            moreTrigger.current?.focus({ preventScroll: true })
            more.current.open = false
          }
        }}>
          <button type="button" className="cete_new_btn" onClick={onAgent}><Icon name="user" size={15} />{t("新建智能体")}</button>
          <button type="button" className="cete_team_btn" onClick={onTeam}><Icon name="users" size={15} />{t("组建团队")}</button>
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
          <hr />
          <button
            type="button"
            aria-label={t("技能中心")}
            title={t("技能中心")}
            data-active={mainView === 'skills' && !workspaceTool}
            onClick={() => setMainView(mainView === 'skills' ? 'chat' : 'skills')}
          >
            <Icon name="layers" size={15} /><span className="cete_nav_label">{t("技能")}</span>
          </button>
          <button
            type="button"
            aria-label={t("任务与收件箱")}
            title={unreadInboxCount > 0 ? t("任务与收件箱（{count} 条未读）", { count: unreadInboxCount }) : activeTasksCount > 0 ? t("任务与收件箱（{count} 个后台任务运行中）", { count: activeTasksCount }) : t("任务与收件箱")}
            className="cete_nav_inbox_btn"
            data-active={mainView === 'tasks' && !workspaceTool}
            onClick={() => setMainView(mainView === 'tasks' ? 'chat' : 'tasks')}
          >
            <Icon name="mail" size={15} /><span className="cete_nav_label">{t("收件箱")}</span>
            {unreadInboxCount > 0 ? (
              <span className="cete_nav_badge">{unreadInboxCount > 99 ? '99+' : unreadInboxCount}</span>
            ) : activeTasksCount > 0 ? (
              <span className="cete_nav_badge cete_nav_badge_run">{activeTasksCount}</span>
            ) : null}
          </button>
          <button type="button" aria-label={t("历史搜索")} title={t("搜索历史消息")} data-active={workspaceTool === 'search'} onClick={() => setWorkspaceTool('search')}>
            <Icon name="history" size={15} /><span className="cete_nav_label">{t("历史搜索")}</span>
          </button>
          <hr />
          <button type="button" data-active={mainView === 'usage'} onClick={() => {
            if (more.current) more.current.open = false
            setMainView('usage')
          }}>
            <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 13V9 M8 13V3 M13 13V6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
            {t("用量与预算")}
          </button>
          {MORE_TOOLS.map(({ tool, label, icon }) => (
            <button key={tool} type="button" data-active={workspaceTool === tool} onClick={() => {
              if (more.current) more.current.open = false
              setWorkspaceTool(tool)
            }}>
              <Icon name={icon} size={15} />
              {tool === 'host' && window.ceteDesktop ? t("工作区工具") : label}
            </button>
          ))}
          <button type="button" className="cete_guide_link" onClick={onGuide} aria-label={t("使用指南")}><Icon name="book" size={15} />{t("指南")}</button>
        </div>
      </details>
    </nav>
  )
}
