import type { ReactNode } from 'react'
import type { ToolStep } from '@cete/contracts/types.ts'
import { TODO_TOOL } from '@cete/contracts/plan.ts'
import { formatDuration, formatSeconds, processSummary, stepSummary, ThinkingBlock, ToolSteps, useTicker } from './chatParts.tsx'
import { t } from '../../i18n/index.ts'
import { Icon } from '../../components/ui/icons.tsx'
import type { Reconnect } from './useRunStream.ts'
import type { WorkspaceLinks } from '../../components/markdown/markdown.tsx'
import { activityCounts } from './toolActivity.ts'

/** Pixel bubbles rise while the agent thinks. They stop when motion is reduced. */
function Bubbles() {
  return <svg className="cete_bubbles" width="14" height="14" viewBox="0 0 14 14" shapeRendering="crispEdges" aria-hidden="true">
    <path d="M0 8h4v4H0z" /><path d="M6 6h3v3H6z" /><path d="M11 9h3v3h-3z" />
  </svg>
}

/** A small pixel fish swims while tools run. The tail has two positions. */
function Swimmer() {
  return <svg className="cete_swimmer" width="20" height="12" viewBox="0 0 10 6" shapeRendering="crispEdges" aria-hidden="true">
    <path d="M3 0h4v1h1v1h1v2H8v1H7v1H3V5H2V4H1V2h1V1h1zM6 2v1h1V2z" fillRule="evenodd" />
    <path d="M0 1h1v1H0zM0 4h1v1H0z" /><path d="M0 2h1v2H0z" />
  </svg>
}

/**
 * One line that says how a reply came about, with the steps behind it.
 * A reply keeps this line in the same place while it is being written and after it is done.
 */
export function ReplyProcess({ reasoning = '', thinkingMs, steps: calls, durationMs, live, open, onToggle, usage, workspace, waitingCalls, senderId, senderName }: {
  reasoning?: string
  thinkingMs?: number
  steps: ToolStep[]
  durationMs?: number
  /** Set while the reply is still being written. */
  live?: { startedAt: number; reasoningStartedAt?: number; writing: boolean; reconnect?: Reconnect }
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
  // The checklist shows these itself.
  const steps = calls.filter(step => step.name !== TODO_TOOL)
  const { active, failed } = activityCounts(steps)
  const waiting = live ? active.find(step => waitingCalls?.has(step.callId)) : undefined
  const queued = active.filter(step => step.queued).length
  const current = waiting ?? active.findLast(step => !step.queued) ?? active.at(-1)
  const working = live && (active.length > 0 || live.reconnect || live.reasoningStartedAt !== undefined || !live.writing)
  const reconnect = live?.reconnect
  const retryIn = reconnect ? Math.ceil((reconnect.retryAt - now) / 1000) : 0
  const elapsed = live ? Math.max(0, now - live.startedAt) : durationMs
  const time = elapsed && elapsed >= 1000 ? formatSeconds(elapsed) : ''
  const errors = failed.length > 0 && <span className="cete_process_failed">{t("{count} 项失败", { count: failed.length })}</span>

  const line = working ? <>
    {waiting ? null : current ? <Swimmer /> : <Bubbles />}
    {current ? <>
      <strong key={current.callId} data-waiting={waiting ? true : undefined}>{waiting ? t("等你批准") : current.queued ? t("排队中") : stepSummary(current, workspace?.root).label}</strong>
      <span key={current.callId + 'target'} className="cete_process_target">{stepSummary(current, workspace?.root).target}</span>
      {queued > 0 ? <span>{t("{running} 项运行中，{queued} 项排队", { running: active.length - queued, queued })}</span>
        : active.length > 1 && <span>{t("等 {count} 项", { count: active.length })}</span>}
    </> : reconnect ? <>
      <strong key="reconnect">{t("正在重新连接 {attempt}/{max}", { attempt: reconnect.attempt, max: reconnect.maxAttempts })}</strong>
      {retryIn > 0 && <span className="cete_process_target">{t("{seconds} 秒后重试", { seconds: retryIn })}</span>}
    </> : <strong key="thinking">{t("正在思考")}</strong>}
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
