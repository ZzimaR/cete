import React from 'react'
import type { WorkspaceTool } from './WorkspaceTools.tsx'
import { Icon } from './icons.tsx'

type Props = {
  assistantActive: boolean
  openingAssistant: boolean
  openAssistantChat: () => Promise<void>
  workspaceTool: WorkspaceTool | null
  setWorkspaceTool: (tool: WorkspaceTool) => void
}

export function WorkspaceNav({ assistantActive, openingAssistant, openAssistantChat, workspaceTool, setWorkspaceTool }: Props) {
  return (
    <nav className="cete_workspace_nav" aria-label="鲸集工作台">
      <button
        type="button"
        aria-label="鲸集管家 · 对话创建"
        title="鲸集管家（直接对话创建智能体与团队）"
        data-active={assistantActive && !workspaceTool}
        disabled={openingAssistant}
        onClick={() => void openAssistantChat()}
      >
        <Icon name="sparkle" size={15} />
      </button>
      <button type="button" aria-label="模板与草稿" title="模板与草稿" data-active={workspaceTool === 'draft'} onClick={() => setWorkspaceTool('draft')}>
        <Icon name="copy" size={15} />
      </button>
      <button type="button" aria-label="历史搜索" title="搜索历史消息" data-active={workspaceTool === 'search'} onClick={() => setWorkspaceTool('search')}>
        <Icon name="history" size={15} />
      </button>
      <button type="button" aria-label="记忆" title="记忆" data-active={workspaceTool === 'memory'} onClick={() => setWorkspaceTool('memory')}>
        <Icon name="brain" size={15} />
      </button>
      <button type="button" aria-label="定时任务" title="定时任务" data-active={workspaceTool === 'schedule'} onClick={() => setWorkspaceTool('schedule')}>
        <Icon name="clock" size={15} />
      </button>
      <button type="button" aria-label="宿主工具" title="宿主工具" data-active={workspaceTool === 'host'} onClick={() => setWorkspaceTool('host')}>
        <Icon name="wrench" size={15} />
      </button>
      <button type="button" aria-label="入门" title="入门" data-active={workspaceTool === 'guide'} onClick={() => setWorkspaceTool('guide')}>
        <Icon name="book" size={15} />
      </button>
    </nav>
  )
}
