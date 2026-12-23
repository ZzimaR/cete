import type { CollabTaskRecord as Task } from '../shared/types.ts'
import { MemberChip, MentionText } from './markdown.tsx'
import { getLocale, localize, t } from './i18n.ts'
import { DeliveryFiles } from './DeliveryPreview.tsx'
import { Icon } from './icons.tsx'

const labels: Record<Task['status'], string> = localize({
  pending: '等待空闲', running: '后台执行中', waiting: '等待前置依赖',
  paused: '已暂停', completed: '已完成', failed: '失败', cancelled: '已取消',
})

export function taskStatus(task: Task) {
  if (task.question) return t("等你答复")
  if (task.reviewPhase && task.status === 'pending') return task.reviewPhase === 'plan' ? t("等待制定验收方案") : t("已交稿，等待验收")
  if (task.reviewPhase && task.status === 'running') return task.reviewPhase === 'plan' ? t("正在制定方案") : t("正在验收")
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
  if (live.reviewing && task.acceptance?.reviewer) return <><MemberChip {...task.acceptance.reviewer} /> {live.planning ? t("正在制定方案") : t("正在验收")}</>
  return [t("{seconds} 秒 · {count} 步", { seconds: Math.max(1, Math.round(live.elapsedMs / 1000)), count: live.stepCount }),
    live.currentStep].filter(Boolean).join(' · ')
}

export function reviewSummary(reason: string) {
  const line = reason.split('\n', 1)[0]!.replace(/^系统核对未通过[:：]\s*/, '')
  if (getLocale() !== 'en') return line
  const exit = /^(工程验收|验收命令)退出码为 (-?\d+)。$/.exec(line)
  if (exit) return t("检查未通过，退出码为 {code}。", { code: exit[2]! })
  return t(line)
}

export function ReviewChecklist({ task, index }: { task: Task; index: number }) {
  const findings = task.acceptance?.reviews?.[index]?.findings
  if (!findings?.length) return null
  return <div className="cete_findings" aria-label={t("逐项验收")}>
    {findings.map(item => <div key={item.id} data-state={item.status}>
      <span role="img" aria-label={item.status === 'pass' ? t("已满足") : item.status === 'fail' ? t("未满足") : t("无法核实")}>
        <Icon name={item.status === 'pass' ? 'check' : item.status === 'fail' ? 'x' : 'clock'} size={13} />
      </span>
      <div><strong><MentionText text={task.acceptance!.criteria[item.id - 1] ?? ''} /></strong>
        <p>{item.status !== 'pass' && <b>{item.status === 'fail' ? t("未满足") : t("无法核实")} · </b>}<MentionText text={item.evidence} /></p>
      </div>
    </div>)}
  </div>
}

export function TaskTimeline({ task, tasks, compact = false }: { compact?: boolean; task: Task; tasks: ReadonlyMap<string, Task> }) {
  const format = (ms: number) => new Date(ms).toLocaleString(getLocale() === 'en' ? 'en-GB' : 'zh-CN',
    { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })
  const requester = task.requesterId === 'user' ? t("用户") : <MemberChip id={task.requesterId} name={task.requesterName} />
  const owner = <MemberChip id={task.ownerId} name={task.ownerName} />
  const live = task.liveProgress
  const reviewer = task.acceptance?.reviewer
  const linked = new Set([task.parentTaskId, ...(task.dependsOnTaskIds ?? [])])
  const history = (
    <>
      <ol aria-label={t("协作时间线")}>
        <li><time>{format(task.createdAtMs)}</time>{requester} {t("委派给")} {owner}</li>
        {Array.from(linked, id => {
          if (!id) return null
          const related = tasks.get(id)
          return <li key={id}>
            <span>{id === task.parentTaskId ? t("上级任务") : t("前置任务")}</span>
            {related ? <><MemberChip id={related.ownerId} name={related.ownerName} /> · <MentionText text={related.objective} /> · {taskStatus(related)}</> : id}
          </li>
        })}
        {task.acceptance?.firstLineChoices && <li><span>{t("交付首行选项")}</span>{task.acceptance.firstLineChoices.join(' · ')}</li>}
        {task.acceptance?.criteria.map((item, index) =>
          <li key={'criterion-' + index}><span>{t("验收标准")}</span><MentionText text={item} /></li>)}
        {task.startedAtMs != null && <li><time>{format(task.startedAtMs)}</time>{owner} {t("开始执行")}</li>}
        {task.answers?.map(item => <li key={item.id}>
          <time>{format(item.answeredAtMs)}</time>{owner} <MentionText text={item.question} />
          <strong>{t("你的答复")}</strong> <MentionText text={item.answer} />
        </li>)}
        {task.reviewQueuedAtMs != null && <li><time>{format(task.reviewQueuedAtMs)}</time>
          {task.reviewPhase === 'plan' ? t("等待制定验收方案") : t("已交稿，等待验收")}</li>}
        {reviewer && <li><span>{t("只读验收人")}</span><MemberChip {...reviewer} /> · {t("返工 ≤ {count} 次", { count: task.acceptance!.maxReworks })}</li>}
        {!reviewer && task.acceptance?.reworks.map((entry, index) => (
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
        {!reviewer && task.acceptance?.evidence && <li><span>{t("验收依据")}</span><MentionText text={task.acceptance.evidence} /></li>}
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
        {task.notifyBotName && <span>{t("完成后唤醒")} <MemberChip id={task.notifyBotId} name={task.notifyBotName} /></span>}
        <code>{task.id}</code>
      </div>
    </>
  )
  const reviews = task.acceptance?.reviews
  const checks = task.acceptance?.checks
  const plan = task.acceptance?.plan
  const last = reviews?.at(-1)
  const filesInReceipt = last?.outcome === 'accepted' && !!last.proofs?.length
  const scope = (plan || checks?.command || checks?.projectCommand || (checks && !filesInReceipt)) && <details className="cete_review_plan">
    <summary><Icon name="chevronRight" size={13} />{plan?.scope === 'limited' ? t("仅只读复核，未运行回归测试") : t("验收方案")}</summary>
    {plan && <div className="cete_review_full">{plan.summary}</div>}
    {checks && <dl>
      {!filesInReceipt && !!checks.files.length && <><dt>{t("交付文件")}</dt><dd><DeliveryFiles task={task} /></dd></>}
      {checks.command && <><dt>{t("局部检查")}</dt><dd><code>{checks.command}</code></dd></>}
      {checks.projectCommand && <><dt>{t("工程回归")}</dt><dd><code>{checks.projectCommand}</code></dd></>}
    </dl>}
  </details>
  if (!reviews?.length) return <div className={scope ? "cete_timeline cete_reviews" : "cete_timeline"}>{scope}{history}</div>
  const single = compact && reviews.length === 1 && last?.outcome === 'accepted'
  return <div className="cete_timeline cete_reviews" data-compact={single}>
    {!single && <div className="cete_review_team">
      {owner}{reviewer && <><Icon name="arrowRight" size={14} /><MemberChip {...reviewer} /></>}
      <time>{new Date(task.createdAtMs).toLocaleDateString(getLocale() === 'en' ? 'en-GB' : 'zh-CN', { month: 'numeric', day: 'numeric' })}</time>
    </div>}
    {scope}
    {reviews.map((entry, index) => {
      const accepted = entry.outcome === 'accepted'
      const command = checks?.projectCommand ?? checks?.command
      const verified = accepted && entry.proofs?.length
      const reason = reviewSummary(entry.reason)
      return <div className="cete_review_entry" key={entry.atMs + '-' + index} data-outcome={entry.outcome}>
        {!single && <div className="cete_review_heading">
          <b>{t("第 {count} 版", { count: index + 1 })}</b>
          <span>{accepted ? t("验收通过") : entry.outcome === 'returned' ? t("退回返工") : t("已暂停")}</span>
          <time title={format(entry.atMs)}>{format(entry.atMs).slice(-5)}</time>
        </div>}
        {verified ? <div className="cete_review_summary">
          {index === reviews.length - 1 && <DeliveryFiles task={task} />}
          {command && entry.proofs?.includes(command + ' · exit 0') && <span><Icon name="check" size={14} />{checks?.projectCommand ? t("工程验收通过") : t("命令通过")}</span>}
        </div> : <div className="cete_review_excerpt"><MentionText text={reason} /></div>}
        <ReviewChecklist task={task} index={index} />
        <details>
          <summary><Icon name="chevronRight" size={13} />{t("验收详情")}</summary>
          {single && <time>{format(entry.atMs)}</time>}
          <div className="cete_review_full"><MentionText text={entry.reason} /></div>
          {!!entry.sharedRoomMemories && <p>{t("执行人与验收人都加载了 {count} 条相同的群记忆。请以实际检查结果为准。", { count: entry.sharedRoomMemories })}</p>}
          {!!entry.proofs?.length && <details>
            <summary><Icon name="chevronRight" size={13} />{t("系统核对记录")}</summary>
            {checks?.command && checks.projectCommand && checks.command !== checks.projectCommand &&
              <p>{t("命令按发起顺序列出，完成顺序可能不同。")}</p>}
            {entry.proofs.map(proof => <div key={proof}><code>{proof}</code></div>)}
          </details>}
          <details><summary><Icon name="chevronRight" size={13} />{t("提交摘要")}</summary><MentionText text={entry.preview} /></details>
        </details>
      </div>
    })}
    <details className="cete_review_history">
      <summary><Icon name="chevronRight" size={13} />{t("任务与归档记录")}</summary>
      {history}
    </details>
  </div>
}
