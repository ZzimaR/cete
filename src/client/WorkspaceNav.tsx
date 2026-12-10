import React, { useRef } from 'react'
import type { WorkspaceTool } from './WorkspaceTools.tsx'
import { Icon } from './icons.tsx'

export type MainView = 'chat' | 'memory' | 'skills' | 'tasks'

type Props = {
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

const MORE_TOOLS = [
  { tool: 'schedule', label: '定时任务', icon: 'clock' },
  { tool: 'host', label: '宿主工具', icon: 'wrench' },
] as const

export function WorkspaceNav({ assistantActive, assistantMissing, openingAssistant, openAssistantChat, mainView, setMainView, workspaceTool, setWorkspaceTool, unreadInboxCount = 0, activeTasksCount = 0 }: Props) {
  const more = useRef<HTMLDetailsElement>(null)
  const moreTrigger = useRef<HTMLElement>(null)
  return (
    <nav className="cete_workspace_nav" aria-label="Cete 工作台">
      <button
        type="button"
        aria-label={assistantMissing ? '创建 Cete 管家' : 'Cete 管家 · 对话创建'}
        title={assistantMissing ? '创建新的 Cete 管家' : 'Cete 管家（对话创建智能体与群聊）'}
        data-active={mainView === 'chat' && assistantActive && !workspaceTool}
        disabled={openingAssistant}
        onClick={() => void openAssistantChat()}
      >
        <Icon name={assistantMissing ? 'plus' : 'sparkle'} size={15} />
        <span>{assistantMissing ? '创建 Cete 管家' : 'Cete 管家'}</span>
      </button>
      <button
        type="button"
        aria-label="记忆中心"
        title="记忆中心"
        data-active={mainView === 'memory' && !workspaceTool}
        onClick={() => setMainView(mainView === 'memory' ? 'chat' : 'memory')}
      >
        <Icon name="brain" size={15} />
      </button>
      <button
        type="button"
        aria-label="技能中心"
        title="技能中心"
        data-active={mainView === 'skills' && !workspaceTool}
        onClick={() => setMainView(mainView === 'skills' ? 'chat' : 'skills')}
      >
        <Icon name="layers" size={15} />
      </button>
      <button
        type="button"
        aria-label="任务与收件箱"
        title={unreadInboxCount > 0 ? `任务与收件箱（${unreadInboxCount} 条未读）` : activeTasksCount > 0 ? `任务与收件箱（${activeTasksCount} 个后台任务运行中）` : '任务与收件箱'}
        className="cete_nav_inbox_btn"
        data-active={mainView === 'tasks' && !workspaceTool}
        onClick={() => setMainView(mainView === 'tasks' ? 'chat' : 'tasks')}
      >
        <Icon name="mail" size={15} />
        {unreadInboxCount > 0 ? (
          <span className="cete_nav_badge">{unreadInboxCount > 99 ? '99+' : unreadInboxCount}</span>
        ) : activeTasksCount > 0 ? (
          <span className="cete_nav_badge cete_nav_badge_run">{activeTasksCount}</span>
        ) : null}
      </button>
      <button type="button" aria-label="历史搜索" title="搜索历史消息" data-active={workspaceTool === 'search'} onClick={() => setWorkspaceTool('search')}>
        <Icon name="search" size={15} />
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
        <summary ref={moreTrigger} aria-label="更多工作台工具" title="更多工作台工具">
          <Icon name="more" size={16} />
        </summary>
        <div className="cete_pop_menu">
          {MORE_TOOLS.map(({ tool, label, icon }) => (
            <button key={tool} type="button" data-active={workspaceTool === tool} onClick={() => {
              if (more.current) more.current.open = false
              setWorkspaceTool(tool)
            }}>
              <Icon name={icon} size={15} />
              {label}
            </button>
          ))}
        </div>
      </details>
    </nav>
  )
}
