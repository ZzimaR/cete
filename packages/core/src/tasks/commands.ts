import { createMentionIndex } from '@cete/contracts/mentions.ts'
import { notice, type Notice } from '@cete/contracts/notice.ts'
import type { BotRecord } from '@cete/contracts/types.ts'
import type { CollaborationService } from '../collaboration/service.ts'
import { clip } from '../text.ts'
import type { BackgroundTasks } from './background.ts'
import type { CeteTaskInboxService } from './service.ts'
import { canReadTask } from './visibility.ts'

// Only a literal command immediately after the addressee controls existing work.
// Further mentions in /steer belong to the task, not the room's speaker queue.
export function parseTaskCommand(text: string, members: BotRecord[]) {
  const input = text.trim()
  if (!input.startsWith('@') || !input.includes('/')) return
  const [first] = createMentionIndex(members).matchNames(input)
  if (first?.index !== 0) return
  const body = input.slice(first.end)
  const action = /^[ \t]+\/(status|pause|cancel|resume)(?:[ \t]+(task-[\w-]+))?$/.exec(body)
  if (action) return { target: first.member, action: action[1], taskId: action[2] }
  const steer = /^[ \t]+\/steer[ \t]+(task-[\w-]+)\s+([\s\S]+)$/.exec(body)
  if (steer) return { target: first.member, action: 'steer', taskId: steer[1], guidance: steer[2]! }
}

export function taskCommandReply(
  { tasks, background, collaboration }: {
    tasks: CeteTaskInboxService; background: BackgroundTasks; collaboration: CollaborationService
  },
  conversationId: string, command: NonNullable<ReturnType<typeof parseTaskCommand>>, sessionId?: string,
): Notice {
  const { target, action, taskId, guidance } = command
  const candidates = tasks.listTasks({
    preview: 'model', conversationId, sessionId, ownerId: target.id, mode: 'async', status: 'active', publicOnly: true, taskId, limit: 200,
  }).filter(task => canReadTask(task, { conversationId, sessionId }))
  const [selected] = candidates
  if (!selected) return notice('No matching active task. Check the Tasks panel.')
  if (candidates.length > 1) {
    return notice('Specify a task, for example `{command}`. No tasks were changed.\n{choices}', {
      command: `@${target.name} /${action} ${selected.id}`,
      choices: candidates.map(t => `- ${t.id} · ${clip(t.objective, 68)}`).join('\n'),
    })
  }
  const { id } = selected
  if (action === 'cancel') {
    background.cancel(id)
    return notice('**[Task cancelled · {id}]** Tasks waiting on it have stopped.', { id })
  }
  if (selected.question) {
    return notice('**[Waiting for your answer · {id}]** {question}\nReply in Tasks or Inbox to continue.', {
      id, question: selected.question.question,
    })
  }
  if (action === 'pause') {
    if (selected.status === 'paused') return notice('That task is already paused.')
    if (selected.status !== 'running' && !(selected.status === 'pending' && selected.reviewPhase)) {
      return notice('This task has not started. You can cancel it in Tasks.')
    }
    background.setPaused(id, true)
    return notice('**[Paused · {id}]** Dependent tasks will wait. Send `{command}` to continue.', {
      id, command: `@${target.name} /resume ${id}`,
    })
  }
  if (action === 'resume' && selected.status === 'paused') {
    const draft = selected.reviewPhase === 'review' ? selected.reviewQueuedAtMs : undefined
    background.setPaused(id, false, draft)
    return draft != null
      ? notice('**[Resumed · {id}]** The original submission is back in the review queue.', { id })
      : notice('**[Resumed · {id}]** Work will continue in the current workspace.', { id })
  }
  if (guidance) {
    return background.steer(id, guidance).delivered === 'live'
      ? notice('**[Guidance received · {id}]** Sent to the active run.', { id })
      : notice('**[Guidance queued · {id}]** The task will use it when it runs or resumes.', { id })
  }
  const live = collaboration.getTaskLiveProgress(id)
  const info = live
    ? notice('Elapsed {seconds}s · Tool calls {count}', { seconds: Math.round(live.elapsedMs / 1000), count: live.stepCount })
    : selected.status === 'paused' && selected.reviewPhase === 'review' ? notice('Review paused. The original submission is saved.')
    : selected.status === 'paused' ? notice('Paused')
    : selected.reviewPhase === 'plan' ? notice('Waiting for review planning')
    : selected.reviewPhase ? notice('Submitted for review')
    : selected.status === 'waiting' ? notice('Waiting for prerequisites')
    : selected.status === 'pending' ? notice('Queued')
    : notice('Running in the background')
  return notice('**[Live progress · {id}]** {info}{preview}', { id, info, preview: live?.previewText ? '\n' + live.previewText : '' })
}
