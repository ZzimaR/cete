import { Notice } from '../../components/ui/Notice.tsx'
import { Tabs } from '../../components/ui/Tabs.tsx'
import { useState } from 'react'
import type { CollabTaskRecord } from '@cete/contracts/types.ts'
import type { ConversationTasks } from './BackgroundTasks.tsx'
import { displayError, displayTaskObjective, t } from '../../i18n/index.ts'
import { MemberChip, MentionText } from '../../components/markdown/markdown.tsx'
import { checkingRunner, resumeLabel, reviewSummary, stepSummary, taskGroup, taskStatus, TaskTimeline } from './TaskProgress.tsx'
import { TaskText } from './TaskText.tsx'
import { TaskQuestion } from './TaskQuestion.tsx'
import { supportsTaskControls } from './taskFlow.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { panelEntry, panelKey, rememberPanel } from '../workspace/panelHistory.ts'

const groups = ['attention', 'active', 'ended'] as const
type Group = typeof groups[number]

function phase(task: CollabTaskRecord) {
  if (checkingRunner(task) || task.question || task.reviewPhase || task.needsDecision) return taskStatus(task)
  if (task.status === 'paused') return t("Paused")
  if (task.status === 'running') {
    if (task.liveProgress?.planning) return t("Planning checks")
    if (task.liveProgress?.reviewing) return t("Reviewing")
    if (task.acceptance?.reworks.length) return t("Revising")
  }
  return taskStatus(task)
}

function CheckSummary({ task, expanded }: { task: CollabTaskRecord; expanded: boolean }) {
  const checks = task.acceptance?.checks
  if (!checks) return null
  const review = task.acceptance?.reviews?.at(-1)
  const first = checks.files[0]
  const files = checks.files.length > 1 ? t("{count} files", { count: checks.files.length })
    : expanded ? first : first?.split('/').at(-1)
  const command = checks.projectCommand ?? checks.command
  const passed = task.status === 'completed' && review?.outcome === 'accepted' &&
    command && review.proofs?.includes(command + ' · exit 0')
  return <div className="cete_room_checks" data-expanded={expanded}>
    {files && !(expanded && review?.outcome === 'accepted' && review.proofs?.length) && <span title={checks.files.join('\n')}><Icon name="file" size={14} />{files}</span>}
    {command && (expanded || passed || !files) && <span title={command}><Icon name={passed ? 'check' : 'terminal'} size={14} />
      {expanded ? command : passed ? (checks.projectCommand ? t("Project checks passed") : t("Command passed")) : command}</span>}
    {!expanded && files && task.status === 'running' && task.liveProgress && !task.liveProgress.reviewing &&
      <span>{t("{seconds}s · {count} steps", { seconds: Math.max(1, Math.round(task.liveProgress.elapsedMs / 1000)), count: task.liveProgress.stepCount })}</span>}
    {expanded && passed && <strong>exit 0</strong>}
  </div>
}

export function RoomTasks({ id, state, room = true, initialTask }: { room?: boolean; id: string; state: ConversationTasks; initialTask?: string }) {
  const key = panelKey('tasks', id, state.sessionId)
  const [filter, setFilter] = useState(() => groups.find(group => group === panelEntry(key).filter))
  const [open, setOpen] = useState(() => initialTask ?? panelEntry(key).selected)
  const choose = (filter?: Group, selected?: string) => {
    setFilter(filter)
    setOpen(selected)
    rememberPanel(key, { filter, selected })
  }
  const [error, setError] = useState('')
  const tasks = state.page?.tasks

  const labels = { attention: t("Needs attention"), active: t("In progress"), ended: t("Closed") }
  const expanded = tasks?.find(task => task.id === open)
  const available = groups.filter(g => tasks?.some(task => taskGroup(task) === g))
  const current = expanded ? taskGroup(expanded) : filter && available.includes(filter) ? filter : available[0]
  const rows = tasks?.filter(task => taskGroup(task) === current) ?? []
  // Newly queued successors must not push their running producers out of view.
  rows.sort((a, b) => Number(a.status === 'waiting') - Number(b.status === 'waiting') || b.updatedAtMs - a.updatedAtMs)
  const linked = new Map(tasks?.map(task => [task.id, task]))
  return <section className="cete_proj_drawer_sec cete_room_tasks">
    <div className="cete_proj_drawer_sec_head">
      <span>{room ? t("Room tasks") : t("Background task")}</span>
      <button type="button" className="cete_icon_btn" aria-label={room ? t("Refresh room tasks") : t("Refresh tasks")}
        onClick={() => { setError(''); state.refresh() }}><Icon name="refresh" size={13} /></button>
    </div>
    {(error || state.error) && <Notice tone="error">{error || state.error}</Notice>}
    {!tasks && !state.error && <span role="status" className="cete_hint">{t("Loading tasks…")}</span>}
    {tasks?.length ? <>
      <Tabs kind="choice" fill label={t("Task status")} value={current!} onChange={next => choose(next)}
        items={groups.map(id => ({ id, label: labels[id], count: tasks.filter(task => taskGroup(task) === id).length, disabled: !available.includes(id) }))} />
      <div className="cete_room_list">
        {!rows.length && <span className="cete_hint">{t("No tasks here yet")}</span>}
        {rows.map(task => {
          const obj = displayTaskObjective(task)
          return <div className="cete_room_row" key={task.id}>
          <button type="button" className="cete_room_subject" aria-label={obj} title={obj} aria-expanded={open === task.id}
            onClick={() => choose(current, open === task.id ? undefined : task.id)}>
            <span>{obj.split(/[\n，。；]/, 1)[0] || obj}</span><Icon name="chevronDown" size={14} />
          </button>
          <div className="cete_room_people">
            <MemberChip id={task.ownerId} name={task.ownerName} />
            {task.acceptance?.reviewer && <><Icon name="arrowRight" size={12} /><MemberChip {...task.acceptance.reviewer} /></>}
            <span className="cete_task_status" data-status={task.status} title={taskStatus(task)}>{phase(task)}</span>
          </div>
          {(task.status !== 'waiting' || open === task.id) && <CheckSummary task={task} expanded={open === task.id} />}
          {open !== task.id && !task.acceptance?.checks?.files.length && task.status === 'running' && task.liveProgress && !task.liveProgress.reviewing &&
            <div className="cete_hint">{stepSummary(task)}</div>}
          {open !== task.id && task.status === 'paused' && !task.needsDecision && task.pauseReason && task.pauseReason !== 'verification' &&
            <div className="cete_hint">{taskStatus(task)}</div>}
          {(open !== task.id || !task.acceptance?.reviews?.length) && task.status === 'paused' && task.pauseReason === 'verification' &&
            <div className="cete_hint"><MentionText text={reviewSummary(task.acceptance?.reviews?.at(-1)) || t("Check the verification feedback in Inbox and fix the issues before resuming.")} /></div>}
          {open === task.id && <>
            {task.question && <TaskQuestion task={task} key={task.question.id} refresh={state.refresh} reply={state.reply(task.question.id)} />}
            <details className="cete_room_result">
              <summary>{t("Task requirements")}</summary>
              <TaskText id={task.id} field="objective" conversationId={id} text={task.objective} more={task.objectiveMore} />
            </details>
            {task.error && <Notice tone="error">{t(task.error)}</Notice>}
            {task.result && <details className="cete_room_result">
              <summary>{task.outdatedBasis ? t("Past delivery · Check the current decision") : t("Deliverable")}</summary>
              <TaskText id={task.id} field="result" outdated={task.outdatedBasis} conversationId={id} text={task.result} more={task.resultMore} />
            </details>}
            <TaskTimeline task={task} tasks={linked} />
          </>}
          {supportsTaskControls(task) && !task.question && (task.status === 'paused' || (open === task.id && (task.status === 'running' || task.reviewPhase))) &&
            <button type="button" className="cete_btn cete_btn_sm" disabled={state.pending.has(task.id)} onClick={async () => {
              setError('')
              try {
                if (await state.change(task, 'toggle')) setFilter(undefined)
              } catch (err) { setError(displayError(err)) }
            }}>{task.status === 'paused' ? resumeLabel(task) : t("Pause")}</button>}
        </div>})}
      </div>
      {state.page?.truncated ? <span className="cete_hint">{t("Only part of the list is shown. Running tasks come first.")}</span>
        : tasks.length >= 100 && <span className="cete_hint">{t("Showing recent and active tasks only")}</span>}
    </> : tasks && <span className="cete_hint">{room ? t("Use + in the room to assign background work and track it here.") : t("No tasks here yet")}</span>}
  </section>
}
