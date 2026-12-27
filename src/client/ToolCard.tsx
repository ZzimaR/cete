import { localize, t, useLocaleRefresh } from './i18n.ts'
import { ensureCeteStyles } from './styles.ts'
import { useWorkbenchPreferences } from './workbenchPreferences.ts'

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

const TOOL_LABELS: Record<string, string> = localize({
  cete_status: t("Cete 状态"),
  cete_bot_list: t("Cete 智能体列表"),
  cete_bot_manage: t("Cete 管理"),
  cete_history: t("Cete 历史记录"),
  cete_ask: t("Cete 对话"),
  cete_ask_team: t("Cete 并发询问"),
  cete_attachment_upload: t("Cete 上传附件"),
  cete_attachment_download: t("Cete 读取附件"),
})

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
  useLocaleRefresh()
  ensureCeteStyles()
  const { palette } = useWorkbenchPreferences()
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
    summary = meta ? `共 ${String(meta.count ?? 0)} 个条目` : t("查询列表")
  } else if (toolName === 'cete_bot_manage') {
    summary = `${String(meta?.action || args.action || '')} ${String(meta?.name || args.name || args.id || '')}`.trim()
  } else if (toolName === 'cete_history') {
    summary = `${String(meta?.name || args.bot || '')}${meta ? ` · ${String(meta.count ?? 0)} 条` : ''}`
  } else if (toolName === 'cete_status') {
    summary = meta ? t("{bots} 个智能体，{rooms} 个群聊", { bots: String(meta.botsCount ?? 0), rooms: String(meta.roomsCount ?? 0) }) : t("检查状态")
  } else {
    summary = String(meta?.fileName || args.filePath || args.attachmentId || '')
  }

  const resultText = phase === 'result' && Array.isArray(block.content)
    ? block.content.filter(b => b.type === 'text' && b.text).map(b => b.text).join('\n')
    : ''

  return (
    <div className="cete_tool_card" data-cete-palette={palette}>
      <button type="button" className="cete_tool_head" onClick={toggle}>
        {isRunning ? <span className="cete_dot_pulse" /> : (
          <span
            className="cete_badge"
            data-tone={isError ? 'error' : 'model'}
            style={{ padding: '0 6px', fontSize: 11 }}
          >
            {isError ? t("失败") : t("完成")}
          </span>
        )}
        <span className="cete_tool_title">{title}</span>
        <span className="cete_tool_summary">{summary}</span>
        <span style={{ fontSize: 11, color: 'var(--dsw-alias-label-caption, #9ca3af)' }}>
          {open ? t("收起") : t("展开")}
        </span>
      </button>
      {open ? (
        <div className="cete_tool_body">
          {resultText || (argsRaw ? `Args: ${argsRaw}` : t("执行中…"))}
        </div>
      ) : null}
    </div>
  )
}
