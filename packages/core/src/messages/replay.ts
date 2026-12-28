import type { CeteStreamEvent } from '@cete/contracts/types.ts'

// A finished reply is in the history. Someone who reconnects still needs the partial
// replies of members who are answering at the same time.
export function unfinishedEvents(events: readonly CeteStreamEvent[], finishedBotId: string): CeteStreamEvent[] {
  const open = new Set<string>()
  for (const event of events) {
    if (event.type === 'bot-start' || event.type === 'agent-waiting') open.add(event.botId)
    else if (event.type === 'bot-done' || event.type === 'bot-pass' || event.type === 'bot-error') open.delete(event.botId)
  }
  open.delete(finishedBotId)
  const queue = open.size ? events.findLast(event => event.type === 'queue-update') : undefined
  return events.filter((event, index) => index === 0 || event === queue ||
    (event.type !== 'queue-update' && 'botId' in event && open.has(event.botId)))
}
