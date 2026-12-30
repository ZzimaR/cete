import type { ToolStep } from '@cete/contracts/types.ts'
import { TODO_TOOL } from '@cete/contracts/plan.ts'
import { formatDuration, formatSeconds, processSummary, stepSummary, ThinkingBlock, ToolSteps, useTicker } from './chatParts.tsx'
import { t } from '../../i18n/index.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { latestThought, modelPhase, type ReplyProgress } from './streamingDraft.ts'
import type { WorkspaceLinks } from '../../components/markdown/markdown.tsx'
import { activityCounts } from './toolActivity.ts'

/** Bubbles rise while the model works. They rest when motion is reduced. */
function Bubbles() {
  return <svg className="cete_bubbles" width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
    <circle cx="4.5" cy="12" r="2.6" /><circle cx="10" cy="8" r="1.8" /><circle cx="14.5" cy="11" r="2.2" />
  </svg>
}

/** A fish swims while tools run. */
function Swimmer() {
  return <svg className="cete_swimmer" width="22" height="16" viewBox="0 0 22 16" aria-hidden="true">
    <path d="M7 8 1.5 4c.8 2.7.8 5.3 0 8z" />
    <path d="M5.5 8C8 4.2 11.4 2.8 14.3 2.8c3.4 0 5.7 2.5 6.4 5.2-.7 2.7-3 5.2-6.4 5.2C11.4 13.2 8 11.8 5.5 8z" />
    <circle cx="16.6" cy="6.7" r="1" />
  </svg>
}

/**
 * One line that says how a reply came about, with the steps behind it.
 * A reply keeps this line in the same place while it is being written and after it is done.
 */
export function ReplyProcess({ reasoning = '', thinkingMs, steps: calls, stepOffset = 0, durationMs, live, open, onToggle, workspace, waitingCalls, senderId, senderName }: {
  reasoning?: string
  thinkingMs?: number
  steps: ToolStep[]
  stepOffset?: number
  durationMs?: number
  /** Set while the reply is still being written. */
  live?: Pick<ReplyProgress, 'startedAt' | 'reasoningStartedAt' | 'textAt' | 'reconnect'>
  open: boolean
  onToggle?: (open: boolean) => void
  workspace?: WorkspaceLinks
  /** Calls that wait for the user's approval. */
  waitingCalls?: ReadonlySet<string>
  senderId?: string
  senderName?: string
}) {
  const now = useTicker(Boolean(live), 1000)
  // The checklist shows these itself.
  const steps = calls.filter(step => step.name !== TODO_TOOL)
  const { active, failed } = activityCounts(steps)
  const waiting = live ? active.find(step => waitingCalls?.has(step.callId)) : undefined
  const queued = active.filter(step => step.queued).length
  const current = waiting ?? active.findLast(step => !step.queued) ?? active.at(-1)
  const phase = live && modelPhase(live, now)
  const reconnect = live?.reconnect
  const retryIn = reconnect ? Math.ceil((reconnect.retryAt - now) / 1000) : 0
  const elapsed = live ? Math.max(0, now - live.startedAt) : durationMs
  const time = elapsed && elapsed >= 1000 ? formatSeconds(elapsed) : ''
  const errors = failed.length > 0 && <span className="cete_process_failed">{t("{count} failed", { count: failed.length })}</span>

  const summary = processSummary(steps)
  const stepCount = stepOffset + steps.length

  const line = live ? <>
    {waiting ? null : current ? <Swimmer /> : <Bubbles />}
    {current ? <>
      <strong key={current.callId} data-waiting={waiting ? true : undefined}>{waiting ? t("Needs your approval") : current.queued ? t("Queued") : stepSummary(current, workspace?.root).label}</strong>
      <span key={current.callId + 'target'} className="cete_process_target">{stepSummary(current, workspace?.root).target}</span>
      {queued > 0 ? <span>{t("{running} running, {queued} queued", { running: active.length - queued, queued })}</span>
        : active.length > 1 && <span>{t("and others, {count} in total", { count: active.length })}</span>}
    </> : reconnect ? <>
      <strong key="reconnect">{t("Reconnecting {attempt}/{max}", { attempt: reconnect.attempt, max: reconnect.maxAttempts })}</strong>
      {retryIn > 0 && <span className="cete_process_target">{t("next try in {seconds}s", { seconds: retryIn })}</span>}
    </> : <>
      <strong key={phase}>{phase === 'replying' ? t("Replying") : phase === 'preparing' ? t("Preparing the next step") : t("Thinking")}</strong>
      {live.reasoningStartedAt !== undefined && <span>{latestThought(reasoning)}</span>}
    </>}
    {errors}
    <span className="cete_process_clock">{[stepCount ? t("Step {count}", { count: stepCount }) : '', time].filter(Boolean).join(' · ')}</span>
  </> : <>
    {steps.length ? <>
      {summary && <strong>{summary}</strong>}
      {time && <span>{t("Took {duration}", { duration: time })}</span>}
      {errors}
    </> : <span>{thinkingMs ? t("Thought for {duration}", { duration: formatDuration(thinkingMs) }) : t("Reasoning")}</span>}
  </>
  if (!reasoning && !steps.length) {
    return live && <div className="cete_process" data-live="true"><div className="cete_process_line" role="status">{line}</div></div>
  }
  return <details className="cete_process" data-live={live ? true : undefined} open={open} onToggle={event => onToggle?.(event.currentTarget.open)}>
    <summary className="cete_process_line">{line}<Icon name="chevronDown" size={13} /></summary>
    <div className="cete_process_body">
      {reasoning && <ThinkingBlock text={reasoning} live={live?.reasoningStartedAt !== undefined} startedAt={live?.reasoningStartedAt}
        thinkingMs={thinkingMs} only={!steps.length} />}
      {steps.length > 0 && <ToolSteps workspace={workspace} steps={steps} live={Boolean(live)} waitingCalls={waitingCalls}
        senderId={senderId} senderName={senderName} />}
    </div>
  </details>
}
