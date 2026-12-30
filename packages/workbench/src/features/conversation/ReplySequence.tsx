import { Fragment } from 'react'
import { TODO_TOOL } from '@cete/contracts/plan.ts'
import type { ReplyStage } from '@cete/contracts/sessions/reply-stages.ts'
import type { ToolStep } from '@cete/contracts/types.ts'
import { SafeMarkdown, type WorkspaceLinks } from '../../components/markdown/markdown.tsx'
import { ReplyProcess } from './ReplyProcess.tsx'
import { TodoList } from './TodoList.tsx'
import type { ReplyProgress } from './streamingDraft.ts'

const emptyStage: ReplyStage = { reasoning: '', text: '', calls: [] }

/** Keep completed work beside its own text and put the live status at the current end. */
export function ReplySequence({ stages, steps, thinkingMs, durationMs, live, expanded, opened, onToggle, workspace,
  waitingCalls, senderId, senderName, latest }: {
  stages: readonly ReplyStage[]
  steps: ToolStep[]
  thinkingMs?: number
  durationMs?: number
  live?: ReplyProgress
  expanded: boolean
  opened?: ReadonlySet<number>
  onToggle?: (index: number, open: boolean) => void
  workspace?: WorkspaceLinks
  waitingCalls?: ReadonlySet<string>
  senderId?: string
  senderName?: string
  latest?: boolean
}) {
  const groups = stages.length ? stages : [emptyStage]
  const byCall = new Map(steps.map(step => [step.callId, step]))
  const placed = new Set(groups.flatMap(stage => stage.calls))
  const unplaced = steps.filter(step => !placed.has(step.callId))
  const todo = steps.findLast(step => step.name === TODO_TOOL)?.callId
  let priorSteps = 0
  return groups.map((stage, index) => {
    const last = index === groups.length - 1
    const active = last ? live : undefined
    const hasText = !!stage.text.trim()
    const calls = stage.calls.flatMap(id => {
      const step = byCall.get(id)
      return step ? [step] : []
    })
    if (last) calls.push(...unplaced)
    const earlier = priorSteps
    priorSteps += calls.filter(step => step.name !== TODO_TOOL).length
    const caret = active && hasText && active.textAt !== undefined && !active.reconnect
    const attrs = { workspace, waitingCalls, senderId, senderName }
    return <Fragment key={index}>
      <ReplyProcess key={String(expanded)} {...attrs} reasoning={stage.reasoning} steps={calls}
        stepOffset={earlier} live={hasText ? undefined : active} thinkingMs={groups.length === 1 ? thinkingMs : undefined}
        durationMs={groups.length === 1 && !active ? durationMs : undefined}
        open={expanded || !!opened?.has(index)} onToggle={onToggle ? value => onToggle(index, value) : undefined} />
      {todo && calls.some(step => step.callId === todo) && <TodoList steps={steps} live={!!live} latest={latest} />}
      {hasText && <div className="cete_turn_body">
        {active ? <div className="cete_streaming"><SafeMarkdown workspace={workspace} text={stage.text} />
          {caret && <span className="cete_caret" />}</div> : <SafeMarkdown workspace={workspace} text={stage.text} />}
      </div>}
      {active && hasText && <ReplyProcess {...attrs} open={false} steps={[]} stepOffset={priorSteps} live={active} />}
    </Fragment>
  })
}
