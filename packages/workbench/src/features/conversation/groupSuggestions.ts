// Suggestions from earlier pages stay visible until their source message loads.
export function groupSuggestions<T extends { sourceMessageId?: string }>(
  messages: readonly { id: string }[],
  suggestions: readonly T[],
) {
  const byMessage = new Map<string, T[]>()
  const unanchored: T[] = []
  if (suggestions.length) {
    const visible = new Set(messages.map(message => message.id))
    for (const suggestion of suggestions) {
      const id = suggestion.sourceMessageId
      if (!id || !visible.has(id)) {
        unanchored.push(suggestion)
        continue
      }
      const group = byMessage.get(id) ?? []
      group.push(suggestion)
      byMessage.set(id, group)
    }
  }
  return { byMessage, unanchored }
}
