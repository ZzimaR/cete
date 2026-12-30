import { Notice } from '../../components/ui/Notice.tsx'
import { Tabs } from '../../components/ui/Tabs.tsx'
import { useState } from 'react'
import type { CollabTaskRecord } from '@cete/contracts/types.ts'
import type { ConversationTasks } from './BackgroundTasks.tsx'
import { displayError, displayTaskObjective, t } from '../../i18n/index.ts'
import { MemberChip, MentionText } from '../../components/markdown/markdown.tsx'
import { resumeLabel, reviewSummary, stepSummary, taskGroup, taskStatus, TaskTimeline } from './TaskProgress.tsx'
import { TaskText } from './TaskText.tsx'
import { TaskQuestion } from './TaskQuestion.tsx'
import { Icon } from '../../components/ui/icons.tsx'

const groups = ['attention', 'active', 'ended'] as const
type Group = typeof groups[number]

function phase(task: CollabTaskRecord) {
  if (task.question || task.reviewPhase) return taskStatus(task)
  if (task.status === 'paused') return t("已暂停")
  if (task.status === 'running') {
    if (task.liveProgress?.planning) return t("正在制定方案")
    if (task.liveProgress?.reviewing) return t("正在验收")
    if (task.acceptance?.reworks.length) return t("返工中")
  }
  return taskStatus(task)
}

function CheckSummary({ task, expanded }: { task: CollabTaskRecord; expanded: boolean }) {
  const checks = task.acceptance?.checks
  if (!checks) return null
  const review = task.acceptance?.reviews?.at(-1)
  const first = checks.files[0]
  const files = checks.files.length > 1 ? t("{count} 个文件", { count: checks.files.length })
    : expanded ? first : first?.split('/').at(-1)
  const command = checks.projectCommand ?? checks.command
  const passed = task.status === 'completed' && review?.outcome === 'accepted' &&
    command && review.proofs?.includes(command + ' · exit 0')
  return <div className="cete_room_checks" data-expanded={expanded}>
    {files && !(expanded && review?.outcome === 'accepted' && review.proofs?.length) && <span title={checks.files.join('\n')}><Icon name="file" size={14} />{files}</span>}
    {command && (expanded || passed || !files) && <span title={command}><Icon name={passed ? 'check' : 'terminal'} size={14} />
      {expanded ? command : passed ? (checks.projectCommand ? t("工程验收通过") : t("命令通过")) : command}</span>}
    {!expanded && files && task.status === 'running' && task.liveProgress && !task.liveProgress.reviewing &&
      <span>{t("{seconds} 秒 · {count} 步", { seconds: Math.max(1, Math.round(task.liveProgress.elapsedMs / 1000)), count: task.liveProgress.stepCount })}</span>}
    {expanded && passed && <strong>exit 0</strong>}
  </div>
}

export function RoomTasks({ id, state, room = true }: { room?: boolean; id: string; state: ConversationTasks }) {
  const [filter, setFilter] = useState<Group>()
  const [open, setOpen] = useState<string>()
  const [error, setError] = useState('')
  const tasks = state.page?.tasks

  const labels = { attention: t("需处理"), active: t("进行中"), ended: t("已结束") }
  const expanded = tasks?.find(task => task.id === open)
  const available = groups.filter(g => tasks?.some(task => taskGroup(task) === g))
  const current = expanded ? taskGroup(expanded) : filter && available.includes(filter) ? filter : available[0]
  const rows = tasks?.filter(task => taskGroup(task) === current) ?? []
  // Newly queued successors must not push their running producers out of view.
  rows.sort((a, b) => Number(a.status === 'waiting') - Number(b.status === 'waiting') || b.updatedAtMs - a.updatedAtMs)
  const linked = new Map(tasks?.map(task => [task.id, task]))
  return <section className="cete_proj_drawer_sec cete_room_tasks">
    <div className="cete_proj_drawer_sec_head">
      <span>{room ? t("本群任务") : t("后台任务")}</span>
      <button type="button" className="cete_icon_btn" aria-label={room ? t("刷新本群任务") : t("刷新任务")}
        onClick={() => { setError(''); state.refresh() }}><Icon name="refresh" size={13} /></button>
    </div>
    {(error || state.error) && <Notice tone="error">{error || state.error}</Notice>}
    {!tasks && !state.error && <span role="status" className="cete_hint">{t("加载任务列表…")}</span>}
    {tasks?.length ? <>
      <Tabs kind="choice" fill label={t("任务状态")} value={current!} onChange={next => { setOpen(undefined); setFilter(next) }}
        items={groups.map(id => ({ id, label: labels[id], count: tasks.filter(task => taskGroup(task) === id).length, disabled: !available.includes(id) }))} />
      <div className="cete_room_list">
        {!rows.length && <span className="cete_hint">{t("这里暂时没有任务")}</span>}
        {rows.map(task => {
          const obj = displayTaskObjective(task.objective)
          return <div className="cete_room_row" key={task.id}>
          <button type="button" className="cete_room_subject" aria-label={obj} title={obj} aria-expanded={open === task.id}
            onClick={() => { setFilter(current); setOpen(open === task.id ? undefined : task.id) }}>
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
          {open !== task.id && task.status === 'paused' && task.pauseReason && task.pauseReason !== 'verification' &&
            <div className="cete_hint">{taskStatus(task)}</div>}
          {(open !== task.id || !task.acceptance?.reviews?.length) && task.status === 'paused' && task.pauseReason === 'verification' &&
            <div className="cete_hint"><MentionText text={reviewSummary(task.acceptance?.reviews?.at(-1)?.reason ?? '') || t("请查看收件箱中的验收反馈，修正后再恢复。")} /></div>}
          {open === task.id && <>
            {task.question && <TaskQuestion task={task} key={task.question.id} refresh={state.refresh} reply={state.reply(task.question.id)} />}
            <details className="cete_room_result">
              <summary>{t("任务要求")}</summary>
              <TaskText id={task.id} field="objective" conversationId={id} text={task.objective} more={task.objectiveMore} />
            </details>
            {task.error && <Notice tone="error">{t(task.error)}</Notice>}
            {task.result && <details className="cete_room_result">
              <summary>{task.outdatedBasis ? t("历史交付 · 请核实最新群决定") : t("交付内容")}</summary>
              <TaskText id={task.id} field="result" outdated={task.outdatedBasis} conversationId={id} text={task.result} more={task.resultMore} />
            </details>}
            <TaskTimeline task={task} tasks={linked} />
          </>}
          {!task.question && (task.status === 'paused' || (open === task.id && (task.status === 'running' || task.reviewPhase))) &&
            <button type="button" className="cete_btn cete_btn_sm" disabled={state.pending.has(task.id)} onClick={async () => {
              setError('')
              try {
                if (await state.change(task, 'toggle')) setFilter(undefined)
              } catch (err) { setError(displayError(err)) }
            }}>{task.status === 'paused' ? resumeLabel(task) : t("暂停")}</button>}
        </div>})}
      </div>
      {state.page?.truncated ? <span className="cete_hint">{t("任务较多，已优先显示运行中的任务。")}</span>
        : tasks.length >= 100 && <span className="cete_hint">{t("仅显示近期任务和进行中的任务")}</span>}
    </> : tasks && <span className="cete_hint">{room ? t("在群聊里点「＋」安排后台工作，进度会显示在这里。") : t("这里暂时没有任务")}</span>}
  </section>
}
