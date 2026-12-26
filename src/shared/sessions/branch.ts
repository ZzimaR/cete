import type { MessageRecord } from '../types.ts'

/** A missing prompt (deletion, page boundary, trim) could have been a private DM. */
export function branchableMessageIds(messages: readonly MessageRecord[]): Set<string> {
  const ids = new Set<string>()
  let publicTurn = false
  let lastSeq: number | undefined
  for (const message of messages) {
    if (lastSeq === undefined || lastSeq + 1 !== message.seq) publicTurn = false
    lastSeq = message.seq
    if (message.role === 'user') {
      publicTurn = message.status === 'done' && !message.dmFromBotId && !message.dmFromBotName
    }
    if (publicTurn && message.status === 'done' && message.text.trim() &&
        !message.dmFromBotId && !message.dmFromBotName && !message.reviewTaskId &&
        !message.sharedDecisionRefs?.length && !message.outdatedBasis) ids.add(message.id)
  }
  return ids
}
