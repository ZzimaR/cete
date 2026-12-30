import type { CollabTaskRecord, PublicBotRecord, TaskIssue } from '@cete/contracts/types.ts'
import { displayTaskObjective, t } from '../../i18n/index.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { BotInlineChip } from '../../components/markdown/markdown.tsx'
import { TaskQuestion } from '../tasks/TaskQuestion.tsx'
import { issueText } from './taskIssue.ts'

/** A room task that waits for the user. A question can be answered right here. */
export function TaskIssueRow({ item, room, owner, task, onOpen, onSelectBot, refresh }: {
  item: TaskIssue
  room: PublicBotRecord
  owner?: PublicBotRecord
  task?: CollabTaskRecord
  onOpen: () => void
  onSelectBot: (id: string) => void
  refresh: () => void
}) {
  return (
    <article className="cete_need_task" data-reason={item.reason}>
      <header>
        <Icon name={item.reason === 'answer' ? 'ask' : 'alert'} size={15} />
        <strong title={displayTaskObjective(item.objective)}>{displayTaskObjective(item.objective)}</strong>
        <button type="button" className="cete_btn cete_btn_sm" onClick={onOpen}>{t("View task")}</button>
      </header>
      <div className="cete_need_team">
        <em>{issueText(item)}</em>
        <BotInlineChip bot={room} compact onSelect={onSelectBot} />
        {owner?.kind === 'bot' ? <BotInlineChip bot={owner} compact onSelect={onSelectBot} /> : <span title={item.ownerName}>{item.ownerName}</span>}
        {item.blocked > 0 && <span>{t("Blocked tasks · {count}", { count: item.blocked })}</span>}
      </div>
      {item.reason === 'answer' && task?.question && <TaskQuestion task={task} refresh={refresh} showMeta={false} />}
    </article>
  )
}
