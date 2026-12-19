import { useEffect, useState } from 'react'
import type { CollabTaskRecord } from '../shared/types.ts'
import { ceteApi } from './api.ts'
import { t } from './i18n.ts'
import { MemberChip, MentionText } from './markdown.tsx'
import { reviewSummary, stepSummary, taskGroup, taskStatus, TaskTimeline } from './TaskProgress.tsx'
import { TaskText } from './TaskText.tsx'
import { Icon } from './icons.tsx'

const groups = ['attention', 'active', 'ended'] as const
type Group = typeof groups[number]

function phase(task: CollabTaskRecord) {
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
    {files && <span title={checks.files.join('\n')}><Icon name="file" size={14} />{files}</span>}
    {command && (expanded || passed || !files) && <span title={command}><Icon name={passed ? 'check' : 'terminal'} size={14} />
      {expanded ? command : passed ? (checks.projectCommand ? t("工程验收通过") : t("命令通过")) : command}</span>}
    {!expanded && files && task.status === 'running' && task.liveProgress && !task.liveProgress.reviewing &&
      <span>{t("{seconds} 秒 · {count} 步", { seconds: Math.max(1, Math.round(task.liveProgress.elapsedMs / 1000)), count: task.liveProgress.stepCount })}</span>}
    {expanded && passed && <strong>exit 0</strong>}
  </div>
}

export function RoomTasks({ id, revision }: { id: string; revision: string }) {
  const [tasks, setTasks] = useState<CollabTaskRecord[]>()
  const [filter, setFilter] = useState<Group>()
  const [open, setOpen] = useState<string>()
  const [error, setError] = useState('')
  const [refresh, setRefresh] = useState(0)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    async function load() {
      try {
        const rows = await ceteApi.listTasks({ conversationId: id, status: 'all', limit: 100 })
        const recent = rows.tasks.filter(task => task.conversationId === id && task.mode === 'async')
        const map = new Map(recent.map(task => [task.id, task]))
        if (rows.tasks.length === 100 && rows.activeCount) {
          const active = await ceteApi.listTasks({ conversationId: id, status: 'active', limit: 200 })
          for (const task of active.tasks) {
            if (task.conversationId === id && task.mode === 'async') map.set(task.id, task)
          }
        }
        if (stopped) return
        const sorted = [...map.values()].sort((a, b) => b.updatedAtMs - a.updatedAtMs)
        setTasks(sorted)
        setError('')
        if (sorted.some(task => taskGroup(task) === 'active')) timer = setTimeout(load, 4000)
      } catch {
        if (!stopped) {
          setError(t("暂时无法同步本群任务"))
          timer = setTimeout(load, 10000)
        }
      }
    }
    void load()
    return () => { stopped = true; clearTimeout(timer) }
  }, [id, revision, refresh])

  const labels = { attention: t("需处理"), active: t("进行中"), ended: t("已结束") }
  const expanded = tasks?.find(task => task.id === open)
  const available = groups.filter(g => tasks?.some(task => taskGroup(task) === g))
  const current = expanded ? taskGroup(expanded) : filter && available.includes(filter) ? filter : available[0]
  const rows = tasks?.filter(task => taskGroup(task) === current) ?? []
  // Newly queued successors must not push their running producers out of view.
  if (current === 'active') rows.sort((a, b) => Number(a.status === 'waiting') - Number(b.status === 'waiting'))
  const linked = new Map(tasks?.map(task => [task.id, task]))
  return <section className="cete_proj_drawer_sec cete_room_tasks">
    <div className="cete_proj_drawer_sec_head">
      <span>{t("本群任务")}</span>
      <button type="button" className="cete_icon_btn" aria-label={t("刷新本群任务")}
        onClick={() => setRefresh(n => n + 1)}><Icon name="refresh" size={13} /></button>
    </div>
    {error && <div role="alert" className="cete_hint">{error}</div>}
    {tasks?.length ? <>
      <div className="cete_room_filters">
        {groups.map(g => <button type="button" key={g} className="cete_filter_pill"
          disabled={!available.includes(g)} data-active={current === g} aria-pressed={current === g}
          onClick={() => { setOpen(undefined); setFilter(g) }}>
          {labels[g]} {tasks.filter(task => taskGroup(task) === g).length}
        </button>)}
      </div>
      <div className="cete_room_list">
        {!rows.length && <span className="cete_hint">{t("这里暂时没有任务")}</span>}
        {rows.map(task => <div className="cete_room_row" key={task.id}>
          <button type="button" className="cete_room_subject" aria-label={task.objective} title={task.objective} aria-expanded={open === task.id}
            onClick={() => { setFilter(current); setOpen(open === task.id ? undefined : task.id) }}>
            <span>{task.objective.split(/[\n，。；]/, 1)[0] || task.objective}</span><Icon name="chevronDown" size={14} />
          </button>
          <div className="cete_room_people">
            <MemberChip id={task.ownerId} name={task.ownerName} />
            {task.acceptance?.reviewer && <><Icon name="arrowRight" size={12} /><MemberChip {...task.acceptance.reviewer} /></>}
            <span className="cete_task_status" data-status={task.status} title={taskStatus(task)}>{phase(task)}</span>
          </div>
          {(task.status !== 'waiting' || open === task.id) && <CheckSummary task={task} expanded={open === task.id} />}
          {(open === task.id || !task.acceptance?.checks?.files.length) && task.status === 'running' && task.liveProgress && !task.liveProgress.reviewing &&
            <div className="cete_hint">{stepSummary(task)}</div>}
          {task.status === 'paused' && task.pauseReason && task.pauseReason !== 'verification' &&
            <div className="cete_hint">{taskStatus(task)}</div>}
          {task.status === 'paused' && task.pauseReason === 'verification' &&
            <div className="cete_hint"><MentionText text={reviewSummary(task.acceptance?.reviews?.at(-1)?.reason ?? '') || t("请查看收件箱中的验收反馈，修正后再恢复。")} /></div>}
          {open === task.id && <>
            <details className="cete_room_result">
              <summary>{t("任务要求")}</summary>
              <TaskText id={task.id} field="objective" conversationId={id} text={task.objective} more={task.objectiveMore} />
            </details>
            {task.error && <div role="alert">{task.error}</div>}
            {task.result && <details className="cete_room_result">
              <summary>{t("交付内容")}</summary>
              <TaskText id={task.id} field="result" conversationId={id} text={task.result} more={task.resultMore} />
            </details>}
            <TaskTimeline task={task} tasks={linked} />
            {(task.status === 'running' || task.status === 'paused') &&
              <button type="button" className="cete_proj_btn" disabled={busy} onClick={async () => {
                setBusy(true)
                try {
                  await ceteApi.setTaskPaused(task.id, task.status === 'running')
                  setFilter(undefined)
                  setRefresh(n => n + 1)
                } catch (err) { setError(String(err)) }
                finally { setBusy(false) }
              }}>{task.status === 'paused' ? t("恢复") : t("暂停")}</button>}
          </>}
        </div>)}
      </div>
      {tasks.length >= 100 && <span className="cete_hint">{t("仅显示近期任务和进行中的任务")}</span>}
    </> : tasks && <span className="cete_hint">{t("在群聊里点「＋」安排后台工作，进度会显示在这里。")}</span>}
  </section>
}
