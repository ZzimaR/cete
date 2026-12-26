// Words and marks that put several names in one list: "@A @B", "@A、@B", "@A 和 @B", "@A and @B".
export const NAME_JOINER = '[\\s,，、&＆+]|以及|和|与|跟|及|and(?=\\s)'
const joinedName = new RegExp('^(?:' + NAME_JOINER + ')+(?=@)', 'iu')

// Keep extraction and assignment on the same Unicode and case-folding rules.
// "@A和@B" has no space, so a joiner only ends a name when another mention follows.
const mentionEnd = /(?:$|[\s,，。:：;；!?！？)）\]、]|\.(?!\w)|(?:以及|[和与跟及&＆+])\s*@)/iu
const MENTION_BOUNDARY = new RegExp('^' + mentionEnd.source, mentionEnd.flags)

// Prose and code are not identities. Only an explicit @name in text can address a member.
export function createMentionIndex<T extends { name: string }>(members: readonly T[]) {
  const byLowerName = new Map<string, T>()
  for (const member of members) {
    const name = member.name.trim().toLowerCase()
    if (name && !byLowerName.has(name)) byLowerName.set(name, member)
  }
  const names = [...byLowerName.keys()].sort((a, b) => b.length - a.length)
    .map(name => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  // Skip literal spans before looking for the longest matching name.
  const literal = /```[\s\S]*?(?:```|$)|`[^`\n]*`|https?:\/\/[^\s<>，。]+/
  const pattern = new RegExp(literal.source + '|(?<![\\w.+%/@-])@(' + names.join('|') +
    ')(?=' + mentionEnd.source + ')', 'g' + mentionEnd.flags)
  const matchNames = (text: string) => {
    const matches: { member: T; index: number; end: number }[] = []
    if (!names.length || !text.includes('@')) return matches
    for (const match of text.matchAll(pattern)) {
      const member = match[1] && byLowerName.get(match[1].toLowerCase())
      if (member) matches.push({ member, index: match.index, end: match.index + match[0].length })
    }
    return matches
  }
  return { byLowerName, matchNames }
}

export function extractExplicitRoomMentions<T extends { id: string; name: string }>(
  text: string,
  members: T[],
  excludeBotId?: string,
): T[] {
  if (!text.includes('@')) return []
  const hits = new Map<string, T>()
  for (const { member } of createMentionIndex(members).matchNames(text)) {
    if (member.id !== excludeBotId) hits.set(member.id, member)
  }
  return [...hits.values()]
}

/** Skip what separates a leading name from the next name, or from the request. */
export function afterName(text: string): string {
  return joinedName.test(text) ? text.replace(joinedName, '') : text.replace(/^[\s,，]+/, '')
}

// A name quoted later in the prompt does not make that member an assignee.
export function isDirectAssignment(text: string, mentions: { name: string }[], batch = false): boolean {
  if (!mentions.length || (!batch && mentions.length > 1)) return false
  let remaining = text.trimStart()
  return mentions.every(member => {
    if (!remaining.toLowerCase().startsWith('@' + member.name.toLowerCase())) return false
    const after = remaining.slice(member.name.length + 1)
    if (!MENTION_BOUNDARY.test(after)) return false
    remaining = afterName(after)
    return true
  })
}

// Suggestions are local and opt-in. Never convert a normal send into a background task.
export function suggestReview<T extends { id: string; name: string }>(text: string, members: T[]) {
  const [worker, reviewer, extra] = extractExplicitRoomMentions(text, members)
  const input = text.trim()
  if (!worker || !reviewer || extra || !input.startsWith('@' + worker.name)) return
  const body = input.slice(worker.name.length + 1).trim()
  const index = body.indexOf('@' + reviewer.name)
  if (index < 1) return
  const before = body.slice(0, index).trim()
  const after = body.slice(index + reviewer.name.length + 1).trim()
  const match = /^(?:进行)?(?:独立|只读)?(?:验收|复核)(?:[，,。\s]*(?:不通过(?:就|则)?|最多|自动)*返工\s*([0123零一二两三])\s*次)?[。.!！\s]*$/u.exec(after)
  const assign = /[，,。；;\s](?:(?:做完|完成|完成后|做完后|然后|再)\s*)?(?:交给|请|让|由)\s*$/u.exec(before)
  if (!match || !assign || !assign.index) return
  const objective = before.slice(0, assign.index).trim().replace(/[，,；;]+$/u, '')
  if (!objective || /(?:不要|无需|别|禁止|不必|不用)$/u.test(objective)) return
  const count = match[1]?.replace('两', '二')
  const limit = count ? (/^\d$/.test(count) ? Number(count) : '零一二三'.indexOf(count)) : 1
  return { worker, reviewer, limit, text: '@' + worker.name + ' @' + reviewer.name + ' ' + objective }
}
