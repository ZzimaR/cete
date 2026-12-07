import React from 'react'
import { ensureCeteStyles } from './styles.ts'

interface ToolViewProps {
  toolName: string
  phase: 'preparing' | 'start' | 'result'
  block: {
    call?: { argsRaw?: string } | null
    argsRaw?: string
    isError?: boolean
    meta?: unknown
    content?: Array<{ type: string; text?: string }>
  }
  useDisclosure: (defaultOpen?: boolean) => [boolean, () => void]
}

const TOOL_LABELS: Record<string, string> = {
  cete_status: 'Cete 状态',
  cete_bot_list: 'Cete Bot 列表',
  cete_bot_manage: 'Cete 管理',
  cete_history: 'Cete 历史记录',
  cete_ask: 'Cete 对话',
  cete_ask_team: 'Cete 并发询问',
  cete_attachment_upload: 'Cete 上传附件',
  cete_attachment_download: 'Cete 读取附件',
}

function safeParseJson(raw?: string): Record<string, unknown> {
  if (!raw) return {}
  try {
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

export function CeteToolCard({ toolName, phase, block, useDisclosure }: ToolViewProps) {
  ensureCeteStyles()
  const [open, toggle] = useDisclosure(false)
  const title = TOOL_LABELS[toolName] || toolName
  const argsRaw = phase === 'result' ? block.call?.argsRaw : block.argsRaw
  const args = safeParseJson(argsRaw)
  const meta = (block.meta && typeof block.meta === 'object' ? block.meta : null) as Record<string, unknown> | null

  const isError = phase === 'result' && Boolean(block.isError)
  const isRunning = phase !== 'result'

  let summary = ''
  if (toolName === 'cete_ask') {
    const target = String(meta?.botName || args.bot || '')
    const prompt = String(meta?.promptPreview || args.text || '').slice(0, 60)
    const bgJob = meta?.jobId ? ` · job ${String(meta.jobId)}` : ''
    summary = `${target}${prompt ? ` · ${prompt}` : ''}${bgJob}`
  } else if (toolName === 'cete_ask_team') {
    const bots = Array.isArray(args.bots) ? args.bots.join(', ') : `${String(meta?.count || 0)} 个 Bot`
    summary = bots
  } else if (toolName === 'cete_bot_list') {
    summary = meta ? `共 ${String(meta.count ?? 0)} 个条目` : '查询列表'
  } else if (toolName === 'cete_bot_manage') {
    summary = `${String(meta?.action || args.action || '')} ${String(meta?.name || args.name || args.id || '')}`.trim()
  } else if (toolName === 'cete_history') {
    summary = `${String(meta?.name || args.bot || '')}${meta ? ` · ${String(meta.count ?? 0)} 条` : ''}`
  } else if (toolName === 'cete_status') {
    summary = meta ? `${String(meta.botsCount ?? 0)} Bot · ${String(meta.roomsCount ?? 0)} 房间` : '检查状态'
  } else {
    summary = String(meta?.fileName || args.filePath || args.attachmentId || '')
  }

  const resultText = phase === 'result' && Array.isArray(block.content)
    ? block.content.filter(b => b.type === 'text' && b.text).map(b => b.text).join('\n')
    : ''

  return (
    <div className="cete_tool_card">
      <button type="button" className="cete_tool_head" onClick={toggle}>
        {isRunning ? <span className="cete_dot_pulse" /> : (
          <span
            className="cete_badge"
            data-tone={isError ? 'error' : 'model'}
            style={{ padding: '0 6px', fontSize: 10.5 }}
          >
            {isError ? '失败' : '完成'}
          </span>
        )}
        <span className="cete_tool_title">{title}</span>
        <span className="cete_tool_summary">{summary}</span>
        <span style={{ fontSize: 11, color: 'var(--dsw-alias-label-caption, #9ca3af)' }}>
          {open ? '收起' : '展开'}
        </span>
      </button>
      {open ? (
        <div className="cete_tool_body">
          {resultText || (argsRaw ? `Args: ${argsRaw}` : '执行中…')}
        </div>
      ) : null}
    </div>
  )
}
