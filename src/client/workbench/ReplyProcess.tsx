import type { ReactNode } from 'react'
import type { ToolStep } from '../../shared/types.ts'
import { formatDuration, formatSeconds, processSummary, stepSummary, ThinkingBlock, ToolSteps, useTicker } from '../chatParts.tsx'
import { t } from '../i18n.ts'
import { Icon } from '../icons.tsx'
import type { WorkspaceLinks } from '../markdown.tsx'
import { activityCounts } from './toolActivity.ts'

/** Pixel bubbles that rise while the agent is busy. They stop when motion is reduced. */
function Bubbles() {
  return <svg className="cete_bubbles" width="14" height="14" viewBox="0 0 14 14" shapeRendering="crispEdges" aria-hidden="true">
    <path d="M0 8h4v4H0z" /><path d="M6 6h3v3H6z" /><path d="M11 9h3v3h-3z" />
  </svg>
}

/**
 * One line that says how a reply came about, with the steps behind it.
 * A reply keeps this line in the same place while it is being written and after it is done.
 */
export function ReplyProcess({ reasoning = '', thinkingMs, steps, durationMs, live, open, onToggle, usage, workspace, waitingCalls, senderId, senderName }: {
  reasoning?: string
  thinkingMs?: number
  steps: ToolStep[]
  durationMs?: number
  /** Set while the reply is still being written. */
  live?: { startedAt: number; reasoningStartedAt?: number; writing: boolean }
  open: boolean
  onToggle?: (open: boolean) => void
  usage?: ReactNode
  workspace?: WorkspaceLinks
  /** Calls that wait for the user's approval. */
  waitingCalls?: ReadonlySet<string>
  senderId?: string
  senderName?: string
}) {
  const now = useTicker(Boolean(live), 1000)
  const { active, failed } = activityCounts(steps)
  const waiting = live ? active.find(step => waitingCalls?.has(step.callId)) : undefined
  const current = waiting ?? active.at(-1)
  const working = live && (active.length > 0 || live.reasoningStartedAt !== undefined || !live.writing)
  const elapsed = live ? Math.max(0, now - live.startedAt) : durationMs
  const time = elapsed && elapsed >= 1000 ? formatSeconds(elapsed) : ''
  const errors = failed.length > 0 && <span className="cete_process_failed">{t("{count} 项失败", { count: failed.length })}</span>

  const line = working ? <>
    {!waiting && <Bubbles />}
    {current ? <>
      <strong data-waiting={waiting ? true : undefined}>{waiting ? t("等你批准") : stepSummary(current, workspace?.root).label}</strong>
      <span className="cete_process_target">{stepSummary(current, workspace?.root).target}</span>
      {active.length > 1 && <span>{t("等 {count} 项", { count: active.length })}</span>}
    </> : <strong>{t("正在思考")}</strong>}
    {errors}
    <span className="cete_process_clock">{[steps.length ? t("第 {count} 步", { count: steps.length }) : '', time].filter(Boolean).join(' · ')}</span>
  </> : <>
    {steps.length ? <>
      {time && <strong>{t("用时 {duration}", { duration: time })}</strong>}
      <span>{processSummary(steps)}</span>
      {errors}
    </> : <span>{!reasoning ? t("回复详情") : thinkingMs ? t("思考了 {duration}", { duration: formatDuration(thinkingMs) }) : t("思考过程")}</span>}
  </>
  if (!reasoning && !steps.length && !usage) {
    return <div className="cete_process" data-live="true"><div className="cete_process_line" role="status">{line}</div></div>
  }
  return <details className="cete_process" data-live={live ? true : undefined} open={open} onToggle={event => onToggle?.(event.currentTarget.open)}>
    <summary className="cete_process_line">{line}<Icon name="chevronDown" size={13} /></summary>
    <div className="cete_process_body">
      {usage}
      {reasoning && <ThinkingBlock text={reasoning} live={live?.reasoningStartedAt !== undefined} startedAt={live?.reasoningStartedAt}
        thinkingMs={thinkingMs} only={!steps.length} />}
      {steps.length > 0 && <ToolSteps workspace={workspace} steps={steps} live={Boolean(live)} waitingCalls={waitingCalls}
        senderId={senderId} senderName={senderName} />}
    </div>
  </details>
}
