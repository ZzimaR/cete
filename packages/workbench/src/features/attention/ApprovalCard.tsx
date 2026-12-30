import { Notice } from '../../components/ui/Notice.tsx'
import { useState } from 'react'
import type { ApprovalDecision, PendingApproval, PublicBotRecord } from '@cete/contracts/types.ts'
import { displayBotName, getLocale, t } from '../../i18n/index.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { toolActivity } from '../conversation/toolActivity.ts'
import { avatarFor } from '../../components/avatars/avatars.tsx'

export function approvalTitle(item: PendingApproval, name: string) {
  switch (item.kind) {
    case 'create': return t("{name} 想新建文件", { name })
    case 'edit': return t("{name} 想修改文件", { name })
    case 'roster': return t("{name} 想更改智能体或群聊", { name })
    case 'web': return item.tool === 'web_search' ? t("{name} 想搜索网页", { name }) : t("{name} 想读取网页", { name })
    default: return toolActivity(item.tool) === 'command' ? t("{name} 想运行命令", { name }) : t("{name} 想使用 {tool}", { name, tool: item.tool })
  }
}

export function approvalSummary(item: PendingApproval) {
  const file = item.path?.split(/[\\/]/).pop()
  return file ? t("等你批准 · {file}", { file }) : t("等你批准")
}

function lineKind(line: string, item: PendingApproval) {
  if (item.kind !== 'create' && item.kind !== 'edit') return undefined
  return line.startsWith('+') ? 'add' : line.startsWith('-') ? 'delete' : line.startsWith('@@') ? 'range' : undefined
}

function approvalRisk(item: PendingApproval): 'low' | 'medium' | 'high' {
  if (item.truncated || item.kind === 'roster' || toolActivity(item.tool) === 'command') return 'high'
  if (item.kind === 'web') return 'low'
  return 'medium'
}

/** Stays above the message box so the request is visible wherever the reader has scrolled. */
export function ApprovalCard({ item, bot, here, more = 0, onOpen, decide }: {
  item: PendingApproval
  bot?: PublicBotRecord
  /** The request belongs to the open conversation. */
  here: boolean
  /** Further requests behind this one. */
  more?: number
  onOpen: () => void
  decide: (id: string, decision: ApprovalDecision) => Promise<void>
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const name = displayBotName(item.botId, bot?.name ?? item.botName)
  const answer = async (decision: ApprovalDecision) => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await decide(item.id, decision)
    } catch (e) {
      setError(t(e instanceof Error ? e.message : String(e)))
      setBusy(false)
    }
  }
  const reason = getLocale() === 'en' ? item.reason?.en : item.reason?.zh ?? item.reason?.en
  const title = approvalTitle(item, name)
  const risk = approvalRisk(item)
  const riskLabel = risk === 'high' ? t("高风险") : risk === 'medium' ? t("修改确认") : t("联网请求")
  const riskTone = risk === 'high' ? 'error' : risk === 'medium' ? 'warn' : 'info'
  const rememberTitle = item.rememberFor !== undefined
    ? t("{name} 在本会话的同一目录中再运行「{command}」时不再询问。重启后失效。", { name, command: item.rememberFor })
    : item.kind === 'web'
    ? t("{name} 在本会话中搜索和读取网页时不再询问。重启后失效。", { name })
    : t("{name} 在本会话中修改已授权目录时不再询问。重启后失效。", { name })
  return (
    <section className="cete_approval" role="group" aria-label={title} data-approval={item.id} data-risk={risk}>
      <header>
        {bot ? avatarFor(bot, 24) : <Icon name="shield" size={18} />}
        <strong aria-live="polite">{title}</strong>
        <span className="cete_chip" data-tone={riskTone}>{riskLabel}</span>
        {!here && <button type="button" className="cete_text_action" onClick={onOpen}>
          {t("在「{name}」中", { name: displayBotName(item.targetId, item.targetName) })}<Icon name="arrowRight" size={12} />
        </button>}
      </header>
      <div className="cete_approval_meta">
        <code>{item.tool}</code>
        {item.path && <code className="cete_approval_path" title={item.path}>{item.path}</code>}
      </div>
      {reason && <p>{reason}</p>}
      {item.truncated && <Notice tone="warning">{t("内容没有完整显示。拿不准时请拒绝，再让智能体分步说明。")}</Notice>}
      {item.detail && <pre tabIndex={0} aria-label={t("请求内容")}>{item.detail.split('\n').map((line, i) =>
        <span key={i} data-kind={lineKind(line, item)}>{line || ' '}{'\n'}</span>)}</pre>}
      {error && <Notice tone="error">{error}</Notice>}
      <footer>
        {more > 0 && <small>{t("另有 {count} 项等你批准", { count: more })}</small>}
        <button type="button" className="cete_btn cete_btn_subtle" disabled={busy} onClick={() => void answer('deny')}>{t("拒绝")}</button>
        {item.canRemember && <button type="button" className="cete_btn" disabled={busy} title={rememberTitle}
          onClick={() => void answer('allow-session')}>{item.rememberFor === undefined || item.rememberFor.length > 40 ? t("本会话都允许")
            : t("本会话都允许 {command}", { command: item.rememberFor })}</button>}
        <button type="button" className={item.truncated ? 'cete_btn cete_btn_danger' : 'cete_btn cete_btn_primary'} disabled={busy} onClick={() => void answer('allow')}>
          {item.truncated ? t("仍要允许") : t("允许这一次")}
        </button>
      </footer>
    </section>
  )
}
