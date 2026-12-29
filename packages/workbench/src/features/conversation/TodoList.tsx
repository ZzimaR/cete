import type { ToolStep } from '@cete/contracts/types.ts'
import type { TodoItem } from '@cete/contracts/plan.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { t } from '../../i18n/index.ts'

const statusLabels = { pending: '未开始', in_progress: '进行中', completed: '已完成' } as const

function StatusMark({ status, live }: { status: TodoItem['status']; live: boolean }) {
  const working = live && status === 'in_progress'
  return <span className={working ? 'cete_todo_mark cete_spinner' : 'cete_todo_mark'} role="img" aria-label={t(statusLabels[status])}>
    {status === 'completed' && <Icon name="check" size={11} strokeWidth={3} />}
  </span>
}

/** The steps an agent works through, ticked off as it goes. A finished list folds once the chat has moved on. */
export function TodoList({ steps, live = false, latest = live }: { steps: readonly ToolStep[]; live?: boolean; latest?: boolean }) {
  const items = steps.findLast(step => step.todos)?.todos
  if (!items?.length) return null
  const done = items.filter(item => item.status === 'completed').length
  const current = items.find(item => item.status === 'in_progress')
  return <details className="cete_todo" open={latest || done < items.length}>
    <summary>
      <Icon name="plan" size={15} />
      <strong>{t("步骤")}</strong>
      <span className="cete_todo_count">{t("已完成 {done}/{count}", { done, count: items.length })}</span>
      <span className="cete_todo_current">{current?.content}</span>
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
