import { TaskText } from './TaskText.tsx'
import { BotInlineChip, MentionText } from './markdown.tsx'
import { t } from './i18n.ts'
import type { CollabTaskRecord, InboxItemRecord, PublicBotRecord } from '../shared/types.ts'
import { Icon } from './icons.tsx'
import { taskStatus } from './TaskProgress.tsx'

function inboxTitle(item: InboxItemRecord): string {
  const name = item.fromBotName ?? ''
  if (item.kind === 'task_completed') return t("{name} 完成了后台任务", { name })
  if (item.kind === 'task_failed' && item.title.includes('超时')) return t("{name} 的后台任务无进展超时", { name })
  if (item.kind === 'task_failed') return t("{name} 的后台任务执行失败", { name })
  return item.title
}

interface Props {
  item: InboxItemRecord
  from?: PublicBotRecord
  task?: CollabTaskRecord
  time: string
  open: boolean
  busy: boolean
  onSelectBot: (id: string) => void
  onToggle: (button: HTMLButtonElement) => void
  onDelete: () => void
  onRead: () => void
  onJump?: () => void
}

export function InboxCard({
  item, from, task, time, open, busy, onSelectBot, onToggle, onDelete, onRead, onJump,
}: Props) {
  return (
    <article className="cete_inbox_card" data-unread={!item.read}>
      <header className="cete_inbox_card_head">
        <div className="cete_inbox_card_meta">
          {!item.read && <span className="cete_inbox_dot" role="img" aria-label={t("未读")} />}
          {from && <BotInlineChip bot={from} onSelect={onSelectBot} compact />}
          {task && <span className="cete_task_status" data-status={task.status}>{taskStatus(task)}</span>}
          <span className="cete_inbox_time">{time}</span>
        </div>
        <button type="button" className="cete_icon_btn" title={t("删除通知")} aria-label={t("删除通知")}
          disabled={busy} onClick={onDelete}>
          <Icon name="trash" size={14} />
        </button>
      </header>
      <strong className="cete_inbox_title"><MentionText text={task?.objective || inboxTitle(item)} /></strong>
      {open ? <div className="cete_inbox_body"><TaskText id={item.id} field="body" text={item.body} more={item.bodyMore} /></div>
        : <div className="cete_inbox_preview"><MentionText text={item.body.replace(/\*\*|^#{1,6} /gm, '')} /></div>}
      <footer className="cete_inbox_card_actions">
        <button type="button" className="cete_text_action" aria-expanded={open} onClick={event => onToggle(event.currentTarget)}>
          {open ? t("收起全文") : t("展开全文")} <Icon name="chevronDown" size={13} />
        </button>
        {onJump && <button type="button" className="cete_btn cete_btn_sm" onClick={onJump}>{t("前往会话")}</button>}
        {!item.read && <button type="button" className="cete_btn cete_btn_sm cete_btn_ghost" disabled={busy}
          onClick={onRead}>{t("标为已读")}</button>}
      </footer>
    </article>
  )
}
