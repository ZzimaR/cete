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
