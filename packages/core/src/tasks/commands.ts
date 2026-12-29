import type { BotRecord } from '@cete/contracts/types.ts'
import type { CollaborationService } from '../collaboration/service.ts'
import { clip } from '../text.ts'
import type { BackgroundTasks } from './background.ts'
import type { CeteTaskInboxService } from './service.ts'

// Ordinary mentions start a new conversation turn. Only explicit task commands
// and messages addressed to a specific task can affect existing work.
export function parseTaskCommand(command: string) {
  const match = command.match(/^#?(task-[\w-]+)(?:\s+|$)/i)
  const taskId = match?.[1]
  const intent = command.slice(match?.[0].length ?? 0).trim().replace(/[.。!！?？]+$/, '')
  if (/^(?:停止|取消|别做了|stop|cancel)(?:吧|任务|当前任务)?$/i.test(intent)) return { taskId, action: 'cancel' }
  if (/^(?:先停|停一下|暂停|pause)(?:吧|呀|一下|任务|当前任务)?$/i.test(intent)) return { taskId, action: 'pause' }
  if (/^(?:恢复|继续|resume)(?:执行|任务)?$/i.test(intent)) return { taskId, action: 'resume' }
  if (!intent || /^(?:现在)?(?:进展|进度|做到哪|到哪一步|状态如何|干得怎么样|做完了吗|progress|status)(?:怎么样|如何|了)?$/i.test(intent)) {
    return { taskId, action: 'status' }
  }
  if (taskId) return { taskId, action: 'steer' }
}

export function taskCommandReply(
  { tasks, background, collaboration }: {
    tasks: CeteTaskInboxService; background: BackgroundTasks; collaboration: CollaborationService
  },
  conversationId: string, targetBot: BotRecord, text: string, originalTaskContent: string, sessionId?: string,
): string | undefined {
  const command = text.trimStart().slice(targetBot.name.length + 1).replace(/^[\s,，:：]+/, '').trim()
  const control = parseTaskCommand(command)
  if (!control) return
  const candidates = tasks.listTasks({
    preview: true, conversationId, sessionId, ownerId: targetBot.id, status: 'active', taskId: control.taskId, limit: 200,
  }).filter(t => t.mode === 'async')
  if (!candidates.length && !control.taskId) return
  const selected = candidates.length === 1 ? candidates[0] : undefined
  if (!candidates.length) {
    return '没有匹配的进行中任务，请在任务面板核对状态。'
  }
  if (!selected) {
    return [
      '请指定任务后再操作，例如 `@' + targetBot.name + ' ' + candidates[0]!.id + ' 暂停`。本次未更改任何任务。',
      ...candidates.map(t => `- ${t.id} · ${clip(t.objective, 68)}`),
    ].join('\n')
  }
  if (control.action === 'cancel') {
    background.cancel(selected.id)
    return `**[已停止后台任务 · ${selected.id}]** 已取消任务并中止等待它的下游任务。`
  }
  if (selected.question) {
    return `**[等待用户答复 · ${selected.id}]** ${selected.question.question}\n请在后台任务或收件箱中回答，答复后自动继续。`
  }
  if (control.action === 'pause' && selected.status !== 'running' && !(selected.status === 'pending' && selected.reviewPhase)) {
    return selected.status === 'paused' ? '该任务已暂停。' : '任务尚未开始，可在任务面板取消。'
  }
  if (control.action === 'pause') {
    background.setPaused(selected.id, true)
    return `**[已暂停 · ${selected.id}]** 下游继续等待。发送 \`@${targetBot.name} ${selected.id} 恢复\` 可从现有工作区继续。`
  }
  if (control.action === 'resume' && selected.status === 'paused') {
    const draft = selected.reviewPhase === 'review' ? selected.reviewQueuedAtMs : undefined
    background.setPaused(selected.id, false, draft)
    if (draft != null) return `**[已恢复 · ${selected.id}]** 已将原稿交回验收队列。`
    return `**[已恢复 · ${selected.id}]** 将先检查已有成果，再继续执行。`
  }
  if (control.action !== 'steer') {
    const live = collaboration.getTaskLiveProgress(selected.id)
    const info = live ? `已耗时 ${Math.round(live.elapsedMs / 1000)} 秒，工具调用 ${live.stepCount} 次。${live.previewText ?? ''}`
      : selected.status === 'paused' && selected.reviewPhase === 'review' ? '验收已暂停，原稿已保留。'
      : selected.status === 'paused' ? '已暂停' : selected.reviewPhase === 'plan' ? '等待制定验收方案' : selected.reviewPhase ? '已交稿，等待验收'
      : selected.status === 'waiting' ? '等待前置任务' : selected.status === 'pending' ? '等待空闲' : '正在后台执行'
    return `**[实时进度 · ${selected.id}]** ${info}`
  }
  const steered = background.steer(selected.id, originalTaskContent)
  return steered.delivered === 'live'
    ? `**[已收到中途补充指令 · ${selected.id}]** 已实时注入当前执行会话，将在下一步前按新要求调整推进。`
    : `**[已收到补充指令 · ${selected.id}]** 已加入补充队列，将在任务执行或恢复时处理。`
}
