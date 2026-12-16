import { CeteError } from '../errors.ts'
import { getDeniedAgentTools } from '../turns/agent-tool-policy.ts'
import { shellTools } from '../../shared/permissionIssues.ts'
import type { BotRecord, MessageRecord } from '../../shared/types.ts'
import { clip } from '../text.ts'

/**
 * Extract only explicitly `@Name`-mentioned members in order of first appearance.
 * Unlike `resolveRoomMentionedMembers`, returns `[]` when no member is explicitly mentioned,
 * and optionally excludes a bot (e.g. the speaker itself) to prevent self-pings.
 */
export function extractExplicitRoomMentions(
  text: string,
  members: BotRecord[],
  excludeBotId?: string,
): BotRecord[] {
  if (!text || members.length === 0) return []
  const candidates = excludeBotId ? members.filter(m => m.id !== excludeBotId) : members
  if (candidates.length === 0) return []
  // Match longest name first so `@Architect Pro` is not shadowed by `@Architect`
  const sorted = [...candidates].sort((a, b) => b.name.length - a.name.length)
  const hits: Array<{ member: BotRecord; index: number }> = []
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

/**
 * Extract `@Name` mentions from a room prompt and match them against member bots.
 * Falls back to all members when no member is explicitly mentioned.
 */
export function resolveRoomMentionedMembers(text: string, members: BotRecord[]): BotRecord[] {
  if (!text || members.length === 0) return members
  const mentioned = extractExplicitRoomMentions(text, members)
  return mentioned.length > 0 ? mentioned : members
}

interface BotCapabilityProfile {
  summary: string
  hasWeb: boolean
  hasShell: boolean
}

export function speakerCapabilityHint(bot: BotRecord): string {
  return bot.mode === 'agent' && bot.modelConfig.source !== 'custom'
    ? '以本轮实际挂载的工具为准'
    : 'Chat · 纯对话（无联网搜索/终端/文件工具权限）'
}

export function describeBotCapabilities(
  bot: BotRecord,
  hostToolNames: ReadonlySet<string>,
): BotCapabilityProfile {
  if (bot.mode !== 'agent' || bot.modelConfig.source === 'custom') {
    return {
      summary: speakerCapabilityHint(bot),
      hasWeb: false,
      hasShell: false,
    }
  }
  const denied = new Set(getDeniedAgentTools(bot))
  const available = (name: string) => hostToolNames.has(name) && !denied.has(name)
  const hasWeb = available('web_search')
  const hasShell = shellTools.some(available)
  const caps: string[] = []
  if (hasWeb) caps.push('联网搜索')
  if (available('web_fetch')) caps.push('读取指定网页')
  if (hasShell) caps.push('终端执行')
  if (available('glob')) caps.push('查找文件')
  if (available('read')) caps.push('读取文件')
  if (available('write')) caps.push('写入文件')
  if (available('edit')) caps.push('编辑文件')
  const summary = caps.length > 0
    ? `Agent · 支持${caps.join('、')}`
    : 'Agent · 工具能力尚未确认，以当前会话挂载为准'
  return { summary, hasWeb, hasShell }
}

export function communicationProfile(bot: BotRecord): string {
  return bot.modelConfig.source !== 'custom' && !bot.deniedTools?.includes('cete_dm')
    ? '可用 cete_dm 私信同事；收到委托后也可在剩余深度和预算内继续咨询'
    : '未启用代问工具'
}

// A name quoted later in the prompt does not make that member an assignee.
export function isDirectAssignment(text: string, mentions: BotRecord[], batch = false): boolean {
  if (!mentions.length || (!batch && mentions.length > 1)) return false
  let remaining = text.trimStart()
  return mentions.every(member => {
    if (!remaining.toLowerCase().startsWith('@' + member.name.toLowerCase())) return false
    remaining = remaining.slice(member.name.length + 1).replace(/^[\s,，]+/, '')
    return true
  })
}

function maskQuotedText(text: string): string {
  return text.replace(/「[^」]*」|『[^』]*』|“[^”]*”|"[^"\n]*"|`[^`\n]*`/gu, '…')
}

// Limit this to standalone prohibitions. Quoted examples do not set policy.
export function forbidsPublicHandoff(text: string): boolean {
  return /(?:^|[。！；，,.!;\n]|^@[^\s]+\s+)\s*(?:请)?(?:不要|禁止|别)(?:公开)?接力(?=\s*(?:$|[。！；，,.!;\n]))/u.test(maskQuotedText(text))
}

// Keep the original message for the speaker. Only mask quoted examples when deciding
// whether a leading assignment is unambiguous enough to skip the router.
export function directRoomSpeakers(text: string, mentioned: BotRecord[], batch: boolean): BotRecord[] {
  if (!text.trimStart().startsWith('@')) return []
  const unquoted = maskQuotedText(text)
  const mentions = unquoted === text ? mentioned : extractExplicitRoomMentions(unquoted, mentioned)
  if (isDirectAssignment(unquoted, mentions, batch)) return mentions
  if (!batch && mentions.length > 1) {
    const first = mentions[0]!
    const body = unquoted.trimStart().slice(first.name.length + 1).trimStart()
    if (isDirectAssignment(unquoted, [first]) && /^(?:请)?(?:私信|代问|私下咨询)\s*@/u.test(body)
      && /(?:只由你|仅由你|你独自)(?:公开)?(?:答复|回复)[。！!]?$/u.test(body)) return [first]
  }
  return []
}

// Distinguish "let X look up ..." from "let X ask Y ...". Only restrict
// unambiguous personal lookups. Delegations and follow-ups keep their tools.
export function isPersonalLookup(text: string, speaker: BotRecord, members: BotRecord[]): boolean {
  const request = text.trimStart().replace(/^(?:请)?(?:让|叫|由|@)\s*/u, '')
  const name = speaker.name.toLowerCase()
  if (!request.toLowerCase().startsWith(name)) return false
  const body = request.slice(speaker.name.length).replace(/^[\s，,：:]+/u, '')
  if (!/^(?:请)?(?:帮我|给我|自己|亲自)?(?:查一下|查查|查询|搜索|搜一下|搜搜|联网查|检索)/u.test(body)) return false
  if (/@|私信|代问|转问|转交|同事|其他人|别人|团队|协作|委托|派发|后台|接力|分工|请教|找人|帮忙|联系|delegate|handoff/i.test(body)) return false
  return !members.some(member => member.id !== speaker.id && body.toLowerCase().includes(member.name.toLowerCase()))
}

export function validateSequence(text: string, members: BotRecord[]): void {
  const mentions = extractExplicitRoomMentions(text, members)
  if (mentions.length < 2 || !isDirectAssignment(text, mentions, true)) {
    throw new CeteError('请在消息开头按执行顺序 @ 至少两名成员。', 'CETE_INVALID_ARGS')
  }
}

export function buildRoutingPrompt(
  room: BotRecord,
  allMembers: BotRecord[],
  hostToolNames: ReadonlySet<string>,
  userText: string,
  history: MessageRecord[],
) {
  const roster = allMembers.map((m) => {
    const caps = describeBotCapabilities(m, hostToolNames)
    const desc = m.description ? ` — ${m.description}` : ''
    return `- ${m.name} [${m.id}] (${caps.summary})${desc} · ${communicationProfile(m)}`
  }).join('\n')

  const recent = history
    .slice(0, -1)
    .slice(-4)
    .map(m => `${m.role === 'user' ? 'User' : (m.senderName || 'Bot')}: ${clip(m.text, 160)}`)
    .join('\n')

  const system = [
    `You are a silent message router for team room "${room.name}".`,
    'Choose which team member(s) should respond to the latest user message. Output ONLY a JSON object: {"recipients":["BotID"],"responseOwner":"BotID","speakers":["BotID"]}.',
    'Rules:',
    '1. If the user addresses or assigns a specific member by name (even without @), return ONLY that member.',
    'Interpret the whole request. Names in quotes, examples, attribution, exclusions and private consultation instructions only identify public speakers when explicitly invited to reply publicly. A leading addressee may quote or consult other names without inviting them.',
    'For a delegated chain, choose only the public owner. Leave private consultation and subsequent public handoffs to that owner. For an unassigned tool request prefer a member with the required capability.',
    '2. If the user asks a focused question or task best owned by one member (or follows up directly on one member\'s last message), return that single member.',
    '3. If the user asks for group discussion, debate, brainstorming, or multiple opinions, return the relevant members (or all members).',
    '4. Use roster IDs. Recipients are addressed members; only speakers reply publicly. Default to the responseOwner alone unless multiple independent replies are requested. For closure needing no reply return {"speakers":[]}.',
    '',
    'Roster:',
    roster,
  ].join('\n')

  const prompt = recent
    ? `Recent context:\n${recent}\n\nLatest user message:\n${userText}`
    : `Latest user message:\n${userText}`

  return { system, prompt }
}

// An empty array is an explicit decision to stay silent. Undefined triggers the caller's fallback.
export function parseSpeakers(response: string, allMembers: BotRecord[]): BotRecord[] | undefined {
  const cleaned = response.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
  const jsonMatch = /\{[\s\S]*\}/.exec(cleaned)
  if (!jsonMatch) return undefined
  const parsed = JSON.parse(jsonMatch[0]) as { speakers?: unknown; responseOwner?: unknown; recipients?: unknown }
  if (!Array.isArray(parsed.speakers)) return undefined
  if (!parsed.speakers.length) return []

  const picked: BotRecord[] = []
  const seen = new Set<string>()
  const recipients = Array.isArray(parsed.recipients) ? parsed.recipients : []
  const owner = typeof parsed.responseOwner === 'string' && recipients.includes(parsed.responseOwner)
    && allMembers.some(member => member.id === parsed.responseOwner)
    ? parsed.responseOwner : undefined
  const speakers = owner && parsed.speakers.length === 1 ? [owner] : parsed.speakers
  for (const rawName of speakers) {
    if (typeof rawName !== 'string') continue
    const norm = rawName.replace(/^@+/, '').trim().toLowerCase()
    if (!norm) continue
    const found = allMembers.find(m => m.name.toLowerCase() === norm || m.id.toLowerCase() === norm)
    if (found && !seen.has(found.id)) {
      seen.add(found.id)
      picked.push(found)
    }
  }
  return picked.length > 0 ? picked : undefined
}
