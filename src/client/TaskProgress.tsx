import type { CollabTaskRecord as Task } from '../shared/types.ts'
import { displayBotName, getLocale, localize, t } from './i18n.ts'
import { Icon } from './icons.tsx'

const labels: Record<Task['status'], string> = localize({
  pending: '等待空闲', running: '后台执行中', waiting: '等待前置依赖',
  paused: '已暂停', completed: '已完成', failed: '失败', cancelled: '已取消',
})

export function taskStatus(task: Task) {
  if (task.status === 'completed' && task.verifierId) return t("验收通过")
  if (task.status === 'paused') {
    if (task.pauseReason === 'file_conflict') return t("文件冲突，已暂停")
    if (task.pauseReason === 'verification') return t("验收未通过，已暂停")
    if (task.pauseReason === 'interrupted') return t("执行中断，已暂停")
  }
  return task.terminationReason === 'timeout' ? t("无进展超时") : labels[task.status]
}

export function taskGroup(task: Task) {
  if (task.status === 'paused' || task.status === 'failed') return 'attention'
  if (task.status === 'completed' || task.status === 'cancelled') return 'ended'
  return 'active'
}

export function stepSummary(task: Task) {
  const live = task.liveProgress
  if (!live || task.status !== 'running') return taskStatus(task)
  return [t("{seconds} 秒 · {count} 步", { seconds: Math.max(1, Math.round(live.elapsedMs / 1000)), count: live.stepCount }),
    live.currentStep].filter(Boolean).join(' · ')
}

export function TaskTimeline({ task, tasks }: { task: Task; tasks: ReadonlyMap<string, Task> }) {
  const format = (ms: number) => new Date(ms).toLocaleString(getLocale() === 'en' ? 'en-GB' : 'zh-CN',
    { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })
  const requester = task.requesterId === 'user' ? t("用户") : displayBotName(task.requesterId, task.requesterName)
  const owner = displayBotName(task.ownerId, task.ownerName)
  const live = task.liveProgress
  const linked = new Set([task.parentTaskId, ...(task.dependsOnTaskIds ?? [])])
  return (
    <div className="cete_timeline">
      <ol aria-label={t("协作时间线")}>
        <li><time>{format(task.createdAtMs)}</time>{t("{from} 委派给 {to}", { from: requester, to: owner })}</li>
        {Array.from(linked, id => {
          if (!id) return null
          const related = tasks.get(id)
          return <li key={id}>
            <span>{id === task.parentTaskId ? t("上级任务") : t("前置任务")}</span>
            {related ? `@${related.ownerName} · ${related.objective} · ${taskStatus(related)}` : id}
          </li>
        })}
        {task.acceptance?.firstLineChoices && <li><span>{t("交付首行选项")}</span>{task.acceptance.firstLineChoices.join(' · ')}</li>}
        {task.acceptance?.criteria.map((item, index) =>
          <li key={'criterion-' + index}><span>{t("验收标准")}</span>{item}</li>)}
        {task.startedAtMs != null && <li><time>{format(task.startedAtMs)}</time>{t("{name} 开始执行", { name: owner })}</li>}
        {task.acceptance?.reworks.map((entry, index) => (
          <li key={'retry-' + index}><time>{format(entry.atMs)}</time>
            {t("自动返工 {count}/{limit}", { count: index + 1, limit: task.acceptance!.maxReworks })} · {entry.reason}
          </li>
        ))}
        {live?.recentSteps?.map((step, index) => (
          <li key={index} data-status={step.status}>
            <span>{step.status === 'done' ? t("已完成") : step.status === 'error' ? t("失败") : t("进行中")}</span>
            {step.name}
          </li>
        ))}
        {task.acceptance?.evidence && <li><span>{t("验收依据")}</span>{task.acceptance.evidence}</li>}
        {task.acceptance?.manifest?.map(file => (
          <li key={file.name} title={file.sha256}><span>{t("已归档")}</span>{file.name} · {file.bytes} B</li>
        ))}
        <li data-status={task.status}>
          <time>{format(task.completedAtMs ?? live?.lastActivityAtMs ?? task.updatedAtMs)}</time>
          {stepSummary(task)}
        </li>
      </ol>
      {live?.previewText && <p className="cete_live_preview">{live.previewText}</p>}
      <div className="cete_timeline_meta">
        <Icon name="history" size={13} />
        {task.mode === 'public' ? t("公开接力") : task.mode === 'async' ? t("后台异步") : t("同步私信")}
        {task.timeoutSec ? <span>{t("无进展阈值 {seconds}s", { seconds: task.timeoutSec })}</span> : null}
        {task.notifyBotName && <span>{t("完成后唤醒 @{name}", { name: task.notifyBotName })}</span>}
        <code>{task.id}</code>
      </div>
    </div>
  )
}
