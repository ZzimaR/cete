/**
 * Extract only explicitly `@Name`-mentioned members in order of first appearance.
 * Unlike `resolveRoomMentionedMembers`, returns `[]` when no member is explicitly mentioned,
 * and optionally excludes a bot (e.g. the speaker itself) to prevent self-pings.
 */
export function extractExplicitRoomMentions<T extends { id: string; name: string }>(
  text: string,
  members: T[],
  excludeBotId?: string,
): T[] {
  if (!text || members.length === 0) return []
  const candidates = excludeBotId ? members.filter(m => m.id !== excludeBotId) : members
  if (candidates.length === 0) return []
  // Match longest name first so `@Architect Pro` is not shadowed by `@Architect`
  const sorted = [...candidates].sort((a, b) => b.name.length - a.name.length)
  const hits: Array<{ member: T; index: number }> = []
  const seen = new Set<string>()
  const occupied: Array<[number, number]> = []

  for (const member of sorted) {
    const escaped = member.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const re = new RegExp(`@${escaped}(?=$|[\\s,，。.:：;；!?！？)）\\]])`, 'giu')
    let match: RegExpExecArray | null
    while ((match = re.exec(text)) !== null) {
      const start = match.index
      const end = start + match[0].length
      if (occupied.some(([s, e]) => start < e && end > s)) continue
      occupied.push([start, end])
      if (!seen.has(member.id)) {
        seen.add(member.id)
        hits.push({ member, index: start })
      }
      break
    }
  }
  hits.sort((a, b) => a.index - b.index)
  return hits.map(h => h.member)
}

// A name quoted later in the prompt does not make that member an assignee.
export function isDirectAssignment(text: string, mentions: { name: string }[], batch = false): boolean {
  if (!mentions.length || (!batch && mentions.length > 1)) return false
  let remaining = text.trimStart()
  return mentions.every(member => {
    if (!remaining.toLowerCase().startsWith('@' + member.name.toLowerCase())) return false
    remaining = remaining.slice(member.name.length + 1).replace(/^[\s,，]+/, '')
    return true
  })
}
