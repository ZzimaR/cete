import type { ToolStep } from '@cete/contracts/types.ts'
import type { TodoItem } from '@cete/contracts/plan.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { t } from '../../i18n/index.ts'

const statusLabels = { pending: 'Not started', in_progress: 'In progress', completed: 'Completed' } as const

function StatusMark({ status, live }: { status: TodoItem['status']; live: boolean }) {
  const working = live && status === 'in_progress'
  return <span className={working ? 'cete_todo_mark cete_spinner' : 'cete_todo_mark'} role="img" aria-label={t(statusLabels[status])}>
    {status === 'completed' && <Icon name="check" size={10} strokeWidth={2.5} />}
  </span>
}

/** Inline collapsible checklist inside the conversation turn. */
export function TodoList({ steps, live = false, latest = live }: {
  steps: readonly ToolStep[]; live?: boolean; latest?: boolean
}) {
  const items = steps.findLast(step => step.todos)?.todos
  if (!items?.length) return null
  const done = items.filter(item => item.status === 'completed').length
  const past = !live && done < items.length
  const current = items.find(item => item.status === 'in_progress')
  const status = current?.status ?? (done === items.length ? 'completed' : 'pending')
  const progress = t("{done}/{count} complete", { done, count: items.length })
  return <details className="cete_todo" open={!past && (latest || done < items.length)}>
    <summary data-status={past ? undefined : status} title={past ? undefined : current?.content}>
      {!past && <StatusMark status={status} live={live} />}
      {!past && <span className="cete_todo_count" aria-label={progress}>{done}/{items.length} {t("Steps")}</span>}
      <span className="cete_todo_current">{past ? t("Earlier plan · Last recorded steps") : current?.content}</span>
      <Icon name="chevronDown" size={14} />
    </summary>
    <ol>
      {items.map((item, index) => <li key={index} data-status={item.status}>
        <StatusMark status={item.status} live={live} />
        <span>{item.content}</span>
      </li>)}
    </ol>
  </details>
}
