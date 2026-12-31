import { Notice } from '../../components/ui/Notice.tsx'
import { useState } from 'react'
import type { ApprovalDecision, PendingApproval, PublicBotRecord } from '@cete/contracts/types.ts'
import { displayBotName, getLocale, t } from '../../i18n/index.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { toolActivity } from '../conversation/toolActivity.ts'
import { avatarFor } from '../../components/avatars/avatars.tsx'

export function approvalTitle(item: PendingApproval, name: string) {
  switch (item.kind) {
    case 'create': return t("{name} wants to create a file", { name })
    case 'edit': return t("{name} wants to edit a file", { name })
    case 'roster': return t("{name} wants to change agents or rooms", { name })
    case 'web': return item.tool === 'web_search' ? t("{name} wants to search the web", { name }) : t("{name} wants to read a web page", { name })
    default: return toolActivity(item.tool) === 'command' ? t("{name} wants to run a command", { name }) : t("{name} wants to use {tool}", { name, tool: item.tool })
  }
}

export function approvalSummary(item: PendingApproval) {
  const file = item.path?.split(/[\\/]/).pop()
  return file ? t("Needs your approval · {file}", { file }) : t("Needs your approval")
}

function lineKind(line: string, item: PendingApproval) {
  if (item.kind !== 'create' && item.kind !== 'edit') return undefined
  return line.startsWith('+') ? 'add' : line.startsWith('-') ? 'delete' : line.startsWith('@@') ? 'range' : undefined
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
  const name = displayBotName(item.botId, bot?.name ?? item.botName, bot)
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
  const detailLines = item.detail ? item.detail.split('\n') : []
  const foldDetail = Boolean(item.detail && item.kind !== 'create' && item.kind !== 'edit' && (detailLines.length > 4 || item.detail.length > 220))
  const detailBlock = item.detail ? (
    <pre tabIndex={0} aria-label={t("Request details")}>{detailLines.map((line, i) =>
      <span key={i} data-kind={lineKind(line, item)}>{line || ' '}{'\n'}</span>)}</pre>
  ) : null
  const rememberTitle = item.rememberFor !== undefined
    ? t("{name} will not ask again before running “{command}” in this folder during this session. This ends when the app restarts.", { name, command: item.rememberFor })
    : item.kind === 'web'
    ? t("{name} will not ask again before searching or reading the web in this session. This ends when the app restarts.", { name })
    : t("{name} can edit the granted folders in this session without asking. This ends when Cete restarts.", { name })
  return (
    <section className="cete_approval" role="group" aria-label={title} data-approval={item.id}>
      <header>
        {bot ? avatarFor(bot, 20) : <Icon name="shield" size={16} />}
        <strong aria-live="polite">{title}</strong>
        <code className="cete_approval_tool">{item.tool}</code>
        {!here && <button type="button" className="cete_text_action" onClick={onOpen}>
          {t("In {name}", { name: displayBotName(item.targetId, item.targetName) })}<Icon name="arrowRight" size={12} />
        </button>}
      </header>
      {item.path && <div className="cete_approval_meta"><code className="cete_approval_path" title={item.path}>{item.path}</code></div>}
      {reason && <p>{reason}</p>}
      {item.truncated && <Notice tone="warning">{t("Some of this request is not shown. If you are unsure, deny it and ask the agent to explain step by step.")}</Notice>}
      {detailBlock && (foldDetail
        ? <details className="cete_approval_detail"><summary>{t("Show details ({count} lines)", { count: detailLines.length })}</summary>{detailBlock}</details>
        : detailBlock)}
      {error && <Notice tone="error">{error}</Notice>}
      <footer>
        {more > 0 && <small>{t("Waiting behind this: {count}", { count: more })}</small>}
        <button type="button" className="cete_btn cete_btn_sm cete_btn_subtle" disabled={busy} onClick={() => void answer('deny')}>{t("Deny")}</button>
        {item.canRemember && <button type="button" className="cete_btn cete_btn_sm" disabled={busy} title={rememberTitle}
          onClick={() => void answer('allow-session')}>{item.rememberFor === undefined ? t("Allow for this session")
            : item.rememberFor === item.detail ? t("Allow this exact command in this session")
            : t("Allow {command} in this session", { command: item.rememberFor })}</button>}
        <button type="button" className={item.truncated ? 'cete_btn cete_btn_sm cete_btn_danger' : 'cete_btn cete_btn_sm cete_btn_primary'} disabled={busy} onClick={() => void answer('allow')}>
          {item.truncated ? t("Allow anyway") : t("Allow once")}
        </button>
      </footer>
    </section>
  )
}
