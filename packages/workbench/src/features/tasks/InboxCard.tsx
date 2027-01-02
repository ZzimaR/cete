import { TaskText } from './TaskText.tsx'
import { BotInlineChip, MemberChip, MemberLabel, MentionText } from '../../components/markdown/markdown.tsx'
import { displayTaskMessage, displayTaskObjective, t } from '../../i18n/index.ts'
import type { CollabTaskRecord, InboxItemRecord, PublicBotRecord } from '@cete/contracts/types.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { taskStatus } from './TaskProgress.tsx'
import { TaskQuestion } from './TaskQuestion.tsx'

function inboxTitle(item: InboxItemRecord) {
  const template = item.kind === 'task_question' ? t("{name} needs your answer")
    : item.kind === 'task_completed' ? t("{name} finished a background task")
    : item.kind === 'task_failed' ? (item.title.includes('Timed out') ? t("{name}'s background task timed out") : t("{name}'s background task failed"))
    : undefined
  return template ? <MemberLabel template={template}><MemberChip id={item.fromBotId} name={item.fromBotName ?? ''} /></MemberLabel>
    : <MentionText text={t(item.title)} />
}

interface Props {
  refresh: () => void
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
  item, from, task, time, open, busy, onSelectBot, onToggle, onDelete, onRead, onJump, refresh,
}: Props) {
  const body = displayTaskMessage(item.body, item.bodyNotice)
  return (
    <article className="cete_inbox_card" data-unread={!item.read}>
      <header className="cete_inbox_card_head">
        <div className="cete_inbox_card_meta">
          {!item.read && <span className="cete_inbox_dot" role="img" aria-label={t("Unread")} />}
          {from && <BotInlineChip bot={from} onSelect={onSelectBot} compact />}
          {task && <span className="cete_task_status" data-status={task.status}>{taskStatus(task)}</span>}
          <span className="cete_inbox_time">{time}</span>
        </div>
        <button type="button" className="cete_icon_btn" title={t("Delete notification")} aria-label={t("Delete notification")}
          disabled={busy} onClick={onDelete}>
          <Icon name="trash" size={14} />
        </button>
      </header>
      <strong className="cete_inbox_title">{task?.objective ? <MentionText text={displayTaskObjective(task)} /> : inboxTitle(item)}</strong>
      {task?.question?.id === item.id ? <TaskQuestion task={task} refresh={refresh} showMeta={!from} />
        : open ? <div className="cete_inbox_body"><TaskText id={item.id} field="body" text={body} more={item.bodyMore} /></div>
        : <div className="cete_inbox_preview"><MentionText text={body
            .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
            .replace(/[`*_~]+|^#{1,6}\s+|^-{3,}$/gm, '')
            .replace(/\s+/g, ' ')
            .trim()} /></div>}
      <footer className="cete_inbox_card_actions">
        {task?.question?.id !== item.id && <button type="button" className="cete_text_action" aria-expanded={open} onClick={event => onToggle(event.currentTarget)}>
          {open ? t("Show less") : t("Read more")} <Icon name="chevronDown" size={13} />
        </button>}
        {onJump && <button type="button" className="cete_btn cete_btn_sm" onClick={onJump}>{t("inbox::Open session")}</button>}
        {!item.read && <button type="button" className="cete_btn cete_btn_sm cete_btn_ghost" disabled={busy}
          onClick={onRead}>{t("Mark read")}</button>}
      </footer>
    </article>
  )
}
