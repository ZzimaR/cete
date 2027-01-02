import type { CollabTaskRecord as Task, ReviewEntry } from '@cete/contracts/types.ts'
import { MemberChip, MentionText, SafeMarkdown } from '../../components/markdown/markdown.tsx'
import { decisionStatus, displayTaskMessage, displayTaskObjective, getLocale, localize, t } from '../../i18n/index.ts'
import { activityLabel, stepActionLabel } from '../conversation/toolActivity.ts'
import { sameObjective } from './taskFlow.ts'
import { DeliveryFiles } from '../workspace/FilePreview.tsx'
import { Icon } from '../../components/ui/icons.tsx'
import { formatTime } from '../../components/ui/time.ts'

const labels: Record<Task['status'], string> = localize({
  pending: 'Waiting until idle', running: 'Running in the background', waiting: 'Waiting on dependencies',
  paused: 'Paused', completed: 'Completed', failed: 'Failed', cancelled: 'Canceled',
})

export function canResumeRepair(task: Task) {
  return task.status === 'paused' && task.pauseReason === 'verification' &&
    task.acceptance?.reviews?.at(-1)?.failedCheck
}

function pendingProbe(task: Task) {
  return task.status === 'paused' && task.pauseReason === 'verification' && task.acceptance?.reviews?.at(-1)?.probe
}

export function resumeLabel(task: Task) {
  if (task.reviewPhase === 'review') return t("Resume review")
  if (pendingProbe(task)) return t("Check example")
  return canResumeRepair(task) ? t("Fix and retest") : t("Resume")
}

// A lease prevents duplicate execution. Only a live executor can confirm progress.
export function checkingRunner(task: Task) {
  return task.mode === 'async' && task.status === 'running' && !!task.runnerId && !task.liveProgress
}

export function taskStatus(task: Task) {
  if (checkingRunner(task)) return t("Checking task status…")
  if (task.question) return t("Awaiting your answer")
  if (task.reviewPhase && task.status === 'pending') return task.reviewPhase === 'plan' ? t("Waiting for review planning") : t("Submitted, awaiting review")
  if (task.reviewPhase && task.status === 'running') return task.reviewPhase === 'plan' ? t("Planning checks") : t("Reviewing")
  if (task.status === 'completed' && task.verifierId) return task.acceptance?.plan?.scope === 'limited' ? t("Reviewed") : t("Verification passed")
  if (task.status === 'paused') {
    if (task.needsDecision) return decisionStatus(task.needsDecision)
    if (task.pauseReason === 'verification' && task.acceptance?.reviews?.at(-1)?.missingEvidence) return decisionStatus('evidence')
    if (task.reviewPhase === 'review' && task.pauseReason === 'verification') return t("Review interrupted · Draft saved")
    if (task.pauseReason === 'file_conflict') return t("Paused due to a file conflict")
    if (canResumeRepair(task)) return t("Test failed, waiting to resume")
    if (pendingProbe(task)) return t("Example awaiting verification")
    if (task.pauseReason === 'verification') return t("Paused after verification failed")
    if (task.pauseReason === 'interrupted') return t("Paused after interruption")
  }
  return task.terminationReason === 'timeout' ? t("No progress timeout") : labels[task.status]
}

export function taskGroup(task: Task) {
  if (task.status === 'paused' || task.status === 'failed') return 'attention'
  if (task.status === 'completed' || task.status === 'cancelled') return 'ended'
  return 'active'
}

export function stepSummary(task: Task) {
  const live = task.liveProgress
  if (!live || task.status !== 'running') return taskStatus(task)
  if (live.reviewing && task.acceptance?.reviewer) return <><MemberChip {...task.acceptance.reviewer} /> {live.planning ? t("Planning checks") : t("Reviewing")}</>
  const seconds = Math.max(1, Math.round(live.elapsedMs / 1000))
  if (!live.stepCount && !live.currentStep) return [t("Working"), t("{seconds} s", { seconds })].join(' · ')
  return [live.stepCount === 1 ? t("{seconds}s · 1 step", { seconds }) : t("{seconds}s · {count} steps", { seconds, count: live.stepCount }),
    live.step ? activityLabel(live.step) : live.currentStep].filter(Boolean).join(' · ')
}

export function reviewSummary(entry?: Pick<ReviewEntry, 'reason' | 'source' | 'reasonNotice'>) {
  if (!entry) return ''
  const summary = displayTaskMessage(entry.reason, entry.reasonNotice).split('\n', 1)[0]!
  if (entry.reasonNotice || entry.source === 'reviewer' || entry.source === 'decision') return summary
  // Older host reviews saved the check reason as a sentence.
  const line = summary.replace(/^系统核对未通过[:：]\s*/, '')
  if (getLocale() !== 'en' || (!entry.source && line === summary)) return line
  const exit = /^(工程验收|验收命令)退出码为 (-?\d+)。$/.exec(line)
  if (exit) return t("Check failed with exit code {code}.", { code: exit[2]! })
  return t(line)
}

export function ReviewChecklist({ task, index }: { task: Task; index: number }) {
  const findings = task.acceptance?.reviews?.[index]?.findings
  if (!findings?.length) return null
  return <div className="cete_findings" aria-label={t("Review checklist")}>
    {findings.map(item => <div key={item.id} data-state={item.status}>
      <span role="img" aria-label={item.status === 'pass' ? t("Met") : item.status === 'fail' ? t("Unmet") : t("Unverified")}>
        <Icon name={item.status === 'pass' ? 'check' : item.status === 'fail' ? 'x' : 'clock'} size={13} />
      </span>
      <div><strong><MentionText text={task.acceptance!.criteria[item.id - 1] ?? ''} /></strong>
        <p>{item.status !== 'pass' && <b>{item.status === 'fail' ? t("Unmet") : t("Unverified")} · </b>}<MentionText text={item.evidence} /></p>
      </div>
    </div>)}
  </div>
}

export function TaskTimeline({ task, tasks, compact = false }: { compact?: boolean; task: Task; tasks: ReadonlyMap<string, Task> }) {
  const clock = (ms: number) => new Date(ms).toLocaleTimeString(getLocale(), { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  const requester = task.requesterId === 'user' ? t("User") : <MemberChip id={task.requesterId} name={task.requesterName} />
  const owner = <MemberChip id={task.ownerId} name={task.ownerName} />
  const live = task.liveProgress
  const lastStep = live?.recentSteps?.at(-1)
  // The final timeline entry already names the file and the action, including a running read.
  const preceding = live?.step?.file && live.step.status !== 'error' && lastStep?.name === live.step.name &&
    lastStep.status === live.step.status ? live.recentSteps?.slice(0, -1) : live?.recentSteps
  const reviewer = task.acceptance?.reviewer
  const linked = new Set([task.parentTaskId, ...(task.dependsOnTaskIds ?? [])])
  const history = (
    <>
      <ol className="cete_timeline_events" aria-label={t("Activity timeline")}>
        <li><time>{formatTime(task.createdAtMs)}</time>{requester} {t("assigned to")} {owner}</li>
        {Array.from(linked, id => {
          if (!id) return null
          const related = tasks.get(id)
          return <li key={id}>
            <span>{id === task.parentTaskId ? t("Parent task") : t("Dependency")}</span>
            {related ? <><MemberChip id={related.ownerId} name={related.ownerName} />
              {!sameObjective(related, task) && <> · <MentionText text={displayTaskObjective(related)} /></>} · {taskStatus(related)}</> : id}
          </li>
        })}
        {task.acceptance?.firstLineChoices && <li><span>{t("Allowed first lines")}</span>{task.acceptance.firstLineChoices.join(' · ')}</li>}
        {task.acceptance?.criteria.map((item, index) =>
          <li key={'criterion-' + index}><span>{t("Acceptance criteria")}</span><MentionText text={item} /></li>)}
        {task.startedAtMs != null && <li><time>{formatTime(task.startedAtMs)}</time>{owner} {t("started work")}</li>}
        {task.answers?.map(item => <li key={item.id}>
          <time>{formatTime(item.answeredAtMs)}</time>{owner} <MentionText text={item.question} />
          <strong>{t("Your answer")}</strong> <MentionText text={item.answer} />
        </li>)}
        {task.acceptance?.reviews?.map((entry, i) => entry.interrupted && <li key={'attempt-' + i}>
          <time>{formatTime(entry.atMs)}</time>{t("Review interrupted")} · {reviewSummary(entry)}
        </li>)}
        {task.reviewQueuedAtMs != null && <li><time>{formatTime(task.reviewQueuedAtMs)}</time>
          {task.reviewPhase === 'plan' ? t("Waiting for review planning") : t("Submitted, awaiting review")}</li>}
        {reviewer && <li><span>{t("Read-only reviewer")}</span><MemberChip {...reviewer} /> · {t("Retries ≤ {count}", { count: task.acceptance!.maxReworks })}</li>}
        {!reviewer && task.acceptance?.reworks.map((entry, index) => (
          <li key={'retry-' + index}><time>{formatTime(entry.atMs)}</time>
            {t("Automatic revision {count}/{limit}", { count: index + 1, limit: task.acceptance!.maxReworks })} · {reviewSummary(entry) || entry.reason}
          </li>
        ))}
        {preceding?.map((step, index) => (
          <li key={index} data-status={step.status}>
            <span>{step.status === 'done' ? t("Completed") : step.status === 'error' ? t("Failed") : t("In progress")}</span>
            {stepActionLabel(step.name, step.status === 'running')}
          </li>
        ))}
        {!reviewer && task.acceptance?.evidence && <li><span>{t("Evidence")}</span><SafeMarkdown text={task.acceptance.evidence} /></li>}
        {task.acceptance?.manifest?.map(file => (
          <li key={file.name} title={file.sha256}><span>{t("Archived")}</span>{file.name} · {file.bytes} B</li>
        ))}
        <li data-status={task.status}>
          <time>{formatTime(task.completedAtMs ?? live?.lastActivityAtMs ?? task.updatedAtMs)}</time>
          {stepSummary(task)}
        </li>
      </ol>
      {live?.previewText && <p className="cete_live_preview">{live.previewText}</p>}
      <details className="cete_run_details">
        <summary><Icon name="chevronRight" size={13} />{t("Run details")}</summary>
        <div className="cete_timeline_meta">
          {task.mode === 'public' ? t("Public hand off") : task.mode === 'async' ? t("Background") : t("Live DM")}
          {task.timeoutSec ? <span>{t("Idle timeout {seconds}s", { seconds: task.timeoutSec })}</span> : null}
          {task.notifyBotName && <span>{t("Notify on completion")} <MemberChip id={task.notifyBotId} name={task.notifyBotName} /></span>}
          <code>{task.id}</code>
        </div>
      </details>
    </>
  )
  const reviews = task.acceptance?.reviews
  const checks = task.acceptance?.checks
  const plan = task.acceptance?.plan
  const last = reviews?.at(-1)
  const filesInReceipt = last?.outcome === 'accepted' && !!last.proofs?.length
  const scope = (plan || checks?.command || checks?.projectCommand || (checks && !filesInReceipt)) && <details className="cete_review_plan">
    <summary><Icon name="chevronRight" size={13} />{plan?.scope === 'limited' ? t("Read-only review, no regression tests") : t("Review plan")}</summary>
    {plan && <div className="cete_review_full"><SafeMarkdown text={plan.summary} /></div>}
    {checks && <dl>
      {!filesInReceipt && !!checks.files.length && <><dt>{t("Deliverables")}</dt><dd><DeliveryFiles task={task} /></dd></>}
      {checks.command && <><dt>{t("Local check")}</dt><dd><code>{checks.command}</code></dd></>}
      {checks.projectCommand && <><dt>{t("task::Regression check")}</dt><dd><code>{checks.projectCommand}</code></dd></>}
    </dl>}
  </details>
  if (!reviews?.length) return <div className={scope ? "cete_timeline cete_reviews" : "cete_timeline"}>{scope}{history}</div>
  const single = compact && reviews.length === 1 && last?.outcome === 'accepted'
  let version = 0
  let previous: typeof last
  return <div className="cete_timeline cete_reviews" data-compact={single}>
    {!single && <div className="cete_review_team">
      {owner}{reviewer && <><Icon name="arrowRight" size={14} /><MemberChip {...reviewer} /></>}
      <time>{new Date(task.createdAtMs).toLocaleDateString(getLocale(), { month: 'short', day: 'numeric' })}</time>
    </div>}
    {scope}
    {reviews.map((entry, index) => {
      if (entry.interrupted) return index === reviews.length - 1 && task.reviewPhase === 'review' && task.pauseReason === 'verification' && <div className="cete_review_entry" key={entry.atMs + '-' + index} data-outcome="paused">
        <div className="cete_review_heading"><span>{t("Review interrupted")}</span><time title={formatTime(entry.atMs)}>{clock(entry.atMs)}</time></div>
        <div className="cete_review_excerpt">{reviewSummary(entry)}</div>
      </div>
      const accepted = entry.outcome === 'accepted'
      const command = checks?.projectCommand ?? checks?.command
      const verified = accepted && entry.proofs?.length
      version++
      const passed = command && command + ' · exit 0'
      const changed = passed && previous && entry.proofs?.includes(passed) && previous.proofs?.some(proof =>
        proof.startsWith(command + ' · exit ') && /^-?[1-9]\d*$/.test(proof.slice((command + ' · exit ').length)))
      previous = entry
      const repair = index === reviews.length - 1 && canResumeRepair(task)
      const reason = repair
        ? t("The worker will check the files, try a fix and retest.")
        : entry.probe ? t("Check this example before making any changes.") : entry.refreshDecisionIds?.length ? t("The old draft was withheld. Only the reply will be revised.") : reviewSummary(entry)
      return <div className="cete_review_entry" key={entry.atMs + '-' + index} data-outcome={entry.refreshDecisionIds?.length ? 'refresh' : entry.outcome}>
        {!single && <div className="cete_review_heading">
          <b>{t("Version {count}", { count: version })}</b>
          <span>{accepted ? (plan?.scope === 'limited' ? t("Reviewed") : t("Verification passed")) : entry.refreshDecisionIds?.length ? t("Recalculating after a change") : entry.outcome === 'returned' ? t("Returned for revision") : entry.missingEvidence ? decisionStatus('evidence') : entry.failedCheck ? t("Test failed") : t("Paused")}</span>
          <time title={formatTime(entry.atMs)}>{clock(entry.atMs)}</time>
        </div>}
        {verified ? <div className="cete_review_summary">
          {index === reviews.length - 1 && <DeliveryFiles task={task} />}
          {command && entry.proofs?.includes(command + ' · exit 0') && <span><Icon name="check" size={14} />{checks?.projectCommand ? t("Project checks passed") : t("Command passed")}</span>}
          {command && !checks?.files.length && <small>{t("File revision not checked")}</small>}
          {changed && <span>{t("The same command failed on the previous revision and passed on this one")}</span>}
        </div> : <div className="cete_review_excerpt"><MentionText text={reason} /></div>}
        {entry.probe && <details className="cete_review_probe">
          <summary><Icon name="chevronRight" size={13} />{t("Reviewer’s example")}</summary>
          <div className="cete_review_full"><b>{t("Input")}</b>{'\n'}{entry.probe.input}</div>
          <div className="cete_review_full"><b>{t("Expected result (unverified)")}</b>{'\n'}{entry.probe.expected}</div>
        </details>}
        <ReviewChecklist task={task} index={index} />
        <details>
          <summary><Icon name="chevronRight" size={13} />{t("Review details")}</summary>
          {single && <time>{formatTime(entry.atMs)}</time>}
          {repair && <p>{reason}</p>}
          {entry.source === 'host' && !entry.failedCheck && <p>{t("System checks were incomplete or failed. No valid peer verdict for this revision.")}</p>}
          {entry.source === 'reviewer' && <p>{t("Reviewed by {name}", { name: reviewer?.name ?? task.verifierId ?? '' })}</p>}
          <div className="cete_review_full"><SafeMarkdown text={displayTaskMessage(entry.reason, entry.reasonNotice)} /></div>
          {!!entry.sharedRoomMemories && <p>{t("Worker and reviewer loaded {count} room memories in common. Check the actual verification results.", { count: entry.sharedRoomMemories })}</p>}
          {!!entry.proofs?.length && <details>
            <summary><Icon name="chevronRight" size={13} />{t("System checks")}</summary>
            {checks?.command && checks.projectCommand && checks.command !== checks.projectCommand &&
              <p>{t("Checks are listed in launch order. They may finish in a different order.")}</p>}
            {entry.proofs.map(proof => <div key={proof}><code>{proof}</code></div>)}
          </details>}
          <details><summary><Icon name="chevronRight" size={13} />{t("Submission preview")}</summary><SafeMarkdown text={entry.preview} /></details>
        </details>
      </div>
    })}
    <details className="cete_review_history">
      <summary><Icon name="chevronRight" size={13} />{t("Task and archive history")}</summary>
      {history}
    </details>
  </div>
}
