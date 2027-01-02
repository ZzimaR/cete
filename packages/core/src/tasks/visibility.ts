import type { CollabTaskRecord } from '@cete/contracts/types.ts'

type Scope = Pick<CollabTaskRecord, 'conversationId' | 'sessionId'> & { taskReadIds?: string[] }

/** Conversation and model access. A mentioned task ID does not grant access to private work. */
export function canReadTask(task: CollabTaskRecord, scope: Scope, reader?: CollabTaskRecord, field?: unknown) {
  if (task.conversationId !== scope.conversationId || task.sessionId !== scope.sessionId || task.mode === 'sync') return false
  if (task.kind === 'studio') {
    // A truncated assignment can page its own source. No other stage inherits this grant.
    return field === 'objective' && reader?.id === task.id && scope.taskReadIds?.includes(task.id) === true
  }
  if (task.postResultToConversation !== false) return true
  if (!reader || reader.mode === 'sync' || reader.kind === 'studio' ||
      reader.conversationId !== scope.conversationId || reader.sessionId !== scope.sessionId) return false
  return reader.id === task.id || reader.parentTaskId === task.id || task.parentTaskId === reader.id ||
    reader.dependsOnTaskIds?.includes(task.id) === true || task.dependsOnTaskIds?.includes(reader.id) === true
}
