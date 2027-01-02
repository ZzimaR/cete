import { useState, type ReactNode } from 'react'
import type { MessageRecord, PublicBotRecord } from '@cete/contracts/types.ts'
import { BotAvatar } from '../../components/avatars/avatars.tsx'
import { SafeMarkdown, type WorkspaceLinks } from '../../components/markdown/markdown.tsx'
import { Icon } from '../../components/ui/icons.tsx'
import { formatTime } from '../../components/ui/time.ts'
import { displayBotName, getLocale, t } from '../../i18n/index.ts'
import { reportPreview } from './deliveries.ts'
import { DeliveryText } from './DeliveryText.tsx'

export function DeliveryDocument({ delivery, text, conversationId, sessionId, workspace, onOpenReport }: {
  delivery: NonNullable<MessageRecord['delivery']>
  text: string
  conversationId: string
  sessionId?: string
  workspace?: WorkspaceLinks
  onOpenReport: (taskId: string, title: string) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const preview = reportPreview(text)
  const title = preview.title || (delivery.kind === 'report' ? t("Final report") : t("Deliverable"))
  return <>
    {!expanded && preview.excerpt && <SafeMarkdown workspace={workspace} text={preview.excerpt} />}
    <button type="button" className="cete_btn cete_delivery_doc" onClick={() => onOpenReport(delivery.taskId, title)}>
      <Icon name="file" size={22} />
      <span><strong title={title}>{title}</strong>
        <small>{t("{count} characters", { count: delivery.length.toLocaleString(getLocale()) })} · {t("Open in side panel")}</small>
      </span>
      <Icon name="sidebar" />
    </button>
    <button type="button" className="cete_text_action cete_delivery_inline" aria-expanded={expanded}
      onClick={() => setExpanded(!expanded)}>
      {expanded ? t("Collapse in chat") : t("Expand in chat")}<Icon name="chevronDown" size={14} />
    </button>
    {expanded && <DeliveryText id={delivery.taskId} conversationId={conversationId} sessionId={sessionId} workspace={workspace} />}
  </>
}

type Submissions = {
  messages: MessageRecord[]
  botById: ReadonlyMap<string, PublicBotRecord>
  render: (msg: MessageRecord) => ReactNode
}

/** Keep the message anchors mounted for history jumps, but don't run tools or render rich text while folded. */
function Contribution({ msg, name, render }: { msg: MessageRecord; name: string; render: Submissions['render'] }) {
  const [open, setOpen] = useState(false)
  return <details className="cete_contribution cete_turn" data-cete-message={msg.id} data-role="bot"
    onToggle={event => { if (event.target === event.currentTarget) setOpen(event.currentTarget.open) }}>
    <summary>
      <strong title={name}>{name}</strong>
      {msg.reviewTaskId && <span>{t("Verification passed")}</span>}
      <span className="cete_turn_time">{formatTime(msg.timestampMs)}</span>
      <Icon name="chevronDown" size={14} />
    </summary>
    {open && render(msg)}
  </details>
}

export function ContributionGroup({ messages, botById, render }: Submissions) {
  const rows = messages.map(msg => {
    const bot = msg.senderId ? botById.get(msg.senderId) : undefined
    return { msg, bot, name: displayBotName(msg.senderId, msg.senderName || bot?.name || 'Bot', bot) }
  })
  const members = [...new Map(rows.map(row => [row.msg.senderId || row.name, row])).values()]
  const single = rows.length === 1
  const label = single ? t("{name} submitted a result", { name: rows[0]!.name })
    : members.length === 1 ? t("{name} submitted {count} results", { name: rows[0]!.name, count: rows.length })
    : t("{count} members submitted results", { count: members.length })
  return <details className="cete_contributions" data-single={single} onToggle={event => {
    // A single contribution requires one click. Keep its disclosure open if another result joins it.
    if (single && event.target === event.currentTarget && event.currentTarget.open)
      event.currentTarget.querySelector('details')?.setAttribute('open', '')
  }}>
    <summary>
      <span className="cete_contributors" aria-hidden="true">
        {members.slice(0, 3).map(({ msg, name, bot }) => (
          <BotAvatar key={msg.id} seed={msg.senderId || name} letter={name.slice(0, 1)} size={20}
            preset={bot?.avatarPreset ?? msg.senderAvatar} color={bot?.avatarColor || msg.senderColor} />
        ))}
      </span>
      <span title={label}>{label}</span>
      {single && rows[0]!.msg.reviewTaskId && <span>{t("Verification passed")}</span>}
      <Icon name="chevronDown" size={14} />
    </summary>
    <div>{rows.map(({ msg, name }) => <Contribution key={msg.id} msg={msg} name={name} render={render} />)}</div>
  </details>
}
