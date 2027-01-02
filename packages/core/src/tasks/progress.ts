import { TODO_TOOL } from '@cete/contracts/plan.ts'
import { inspectTools } from '../turns/plan.ts'
import type { ActivityStep, CollabTaskLiveProgress, ToolStep } from '@cete/contracts/types.ts'
import { activityFile } from '@cete/contracts/workspacePreview.ts'
import type { TurnStreamCallbacks } from '../turns/types.ts'

export interface TaskProgress {
  startedAtMs: number
  lastActivityAtMs: number
  stepCount: number
  mayHaveEffects?: boolean
  recentSteps: (ActivityStep & { callId: string })[]
  previewText: string
  /** Protocol fields belong to the private turn until the complete record is validated. */
  suppressPreview?: boolean
}

export function activityStep(live: TaskProgress): ActivityStep | undefined {
  const step = live.recentSteps.findLast(s => s.status === 'running' && !s.queued)
    ?? live.recentSteps.findLast(s => s.status === 'running') ?? live.recentSteps.at(-1)
  if (step) return { name: step.name, status: step.status, file: step.file, queued: step.queued }
}

export function describeProgress(live: TaskProgress, canSteer: boolean): CollabTaskLiveProgress {
  const lastStep = activityStep(live)
  const previewText = live.previewText.trim().slice(-240)
  return {
    elapsedMs: Math.max(0, Date.now() - live.startedAtMs),
    lastActivityAtMs: live.lastActivityAtMs,
    stepCount: live.stepCount,
    ...(lastStep ? {
      currentStep: lastStep.name, step: lastStep,
      recentSteps: live.recentSteps.slice(-5).map(({ name, status }) => ({ name, status })),
    } : {}),
    ...(previewText ? { previewText } : {}),
    canSteer,
  }
}

// Stop at a credential marker even before the value is long enough to
// match a complete key. Never keep its continuation in the rolling window.
const secretStart = /\b(?:sk-|gh[pousr]_|AKIA|AIza|Bearer\s)|-----BEGIN|(?:api[_-]?key|secret|passw(?:ord|d)|access[_-]?token)["']?\s*[:=]/i

export function taskActivity(
  live: TaskProgress | undefined, touch: (plannedWaitMs?: number) => void, record: NonNullable<TurnStreamCallbacks['onToolResult']>,
): TurnStreamCallbacks {
  let hidden = false
  let privateBlock = false
  let needsValue = false
  if (live) live.previewText = ''
  function activity(plannedWaitMs = 0) {
    touch(plannedWaitMs)
    if (live) live.lastActivityAtMs = Date.now()
  }
  function step({ callId, name, status, argsPreview, queued }: ToolStep) {
    activity()
    if (!live) return
    const index = live.recentSteps.findIndex(item => item.callId === callId)
    const item = { callId, name, status, queued, file: activityFile(name, argsPreview) }
    if (index >= 0) live.recentSteps[index] = item
    else live.recentSteps.push(item)
    if (live.recentSteps.length > 30) live.recentSteps.shift()
  }
  return {
    onReasoningDelta: () => activity(),
    onWaiting: () => activity(),
    onRetry(notice) {
      activity(notice.delayMs)
      hidden = privateBlock = needsValue = false
      if (live) live.previewText = ''
    },
    onTextDelta(delta) {
      activity()
      if (!live || live.suppressPreview) return
      for (const line of delta.split(/(?<=\n)/)) {
        if (!hidden) {
          const text = live.previewText + line
          const marker = secretStart.exec(text)
          privateBlock = marker?.[0].toUpperCase() === '-----BEGIN'
          needsValue = !!marker && !text.slice(marker.index + marker[0].length).trim()
          hidden = !!marker
          live.previewText = text.slice(0, marker?.index).slice(-600)
        } else if (line.trim()) {
          needsValue = false
          if (/-----BEGIN/i.test(line)) privateBlock = true
        }
        if (hidden && !privateBlock && !needsValue && line.endsWith('\n')) {
          live.previewText += '\n'
          hidden = false
        }
      }
    },
    onToolCall(call) {
      if (live) {
        live.stepCount++
        // Unknown tools may mutate state. Do not infer replay safety from command text or tool output.
        if (!inspectTools.has(call.name) && call.name !== TODO_TOOL &&
            !['git_diff', 'web_search', 'web_fetch'].includes(call.name)) live.mayHaveEffects = true
      }
      step(call)
    },
    onToolResult(result) {
      step(result)
      record(result)
    },
    onToolProgress: step,
  }
}
