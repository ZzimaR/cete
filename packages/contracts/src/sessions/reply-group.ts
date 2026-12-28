import type { MessageRecord } from '../types.ts'

/** The latest reply, with everyone who answered at the same time. Empty after a user message. */
export function latestReplies(messages: readonly MessageRecord[]): MessageRecord[] {
  const last = messages.at(-1)
  if (last?.role !== 'bot') return []
  const group = last.together?.id
  if (!group) return [last]
  const replies: MessageRecord[] = []
  for (let i = messages.length - 1; i >= 0 && messages[i]!.role === 'bot'; i--) {
    if (messages[i]!.together?.id === group) replies.unshift(messages[i]!)
  }
  return replies
}

/**
 * Replies are saved as soon as they finish, so nothing is lost if the app closes.
 * Show members who answered together in the order the user addressed them.
 * Messages from outside the group keep their places.
 */
export function inAddressedOrder<T extends Pick<MessageRecord, 'together'>>(messages: readonly T[]): T[] {
  const slots = new Map<string, number[]>()
  messages.forEach((message, position) => {
    const id = message.together?.id
    if (id) slots.set(id, [...(slots.get(id) ?? []), position])
  })
  const ordered = [...messages]
  for (const positions of slots.values()) {
    const group = positions.map(position => messages[position]!).sort((a, b) => a.together!.index - b.together!.index)
    positions.forEach((position, i) => { ordered[position] = group[i]! })
  }
  return ordered
}
