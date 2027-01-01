import { parseChecks, requireCommandSupport } from '../tasks/delivery-audit.ts'
import { roomCriteria } from '../tasks/acceptance.ts'
import { CeteError } from '../errors.ts'
import { getDeniedAgentTools } from '../turns/agent-tool-policy.ts'
import { shellTools } from '@cete/contracts/permissionIssues.ts'
import { historyTarget, legacySessionId } from '@cete/contracts/sessions/catalog.ts'
import type { BotRecord, MessageRecord } from '@cete/contracts/types.ts'
import type { ResolvedCeteConfig } from '../config.ts'
import { resolveModelRoute } from '../model-routing.ts'
import { safeGetService } from '../services.ts'
import type { LlmRuntime } from '../turns/protocol.ts'
import type { SpeakerServices } from '../turns/speaker.ts'
import { combineSignals } from '../watchdog.ts'
import { clip } from '../text.ts'

import { afterName, extractExplicitRoomMentions, isDirectAssignment } from '@cete/contracts/mentions.ts'
import { maskQuotedText } from '@cete/contracts/speaker-plan.ts'
export { extractExplicitRoomMentions, isDirectAssignment }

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
    ? 'the tools mounted in this turn'
    : 'Chat · conversation only (no web search, terminal or file tools)'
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
  if (hasWeb) caps.push('web search')
  if (available('web_fetch')) caps.push('reading a given URL')
  if (hasShell) caps.push('terminal')
  if (available('glob')) caps.push('finding files')
  if (available('read')) caps.push('reading files')
  if (available('write')) caps.push('writing files')
  if (available('edit')) caps.push('editing files')
  const summary = caps.length > 0
    ? `Agent · ${caps.join(', ')}`
    : 'Agent · tools not confirmed, use those mounted in the session'
  return { summary, hasWeb, hasShell }
}

export function communicationProfile(bot: BotRecord): string {
  return bot.modelConfig.source !== 'custom' && !bot.deniedTools?.includes('cete_dm')
    ? 'can message teammates with cete_dm, also within the remaining depth and budget when working on a request'
    : 'cannot consult teammates'
}

// Limit this to standalone prohibitions. Quoted examples do not set policy.
export function forbidsPublicHandoff(text: string): boolean {
  return /(?:^|[。！；，,.!;\n]|^@[^\s]+\s+)\s*(?:请)?(?:不要|禁止|别)(?:公开)?接力(?=\s*(?:$|[。！；，,.!;\n]))/u.test(maskQuotedText(text))
}

/** A single leading address gives the named member the job unless the user asks for delegation. */
export function isSoloAssignment(text: string, speaker: BotRecord, members: BotRecord[]): boolean {
  const mentions = extractExplicitRoomMentions(text, members)
  if (mentions[0]?.id !== speaker.id || !isDirectAssignment(text, mentions)) return false
  const task = maskQuotedText(text.trimStart().slice(speaker.name.length + 1))
  // Match the roster name itself, including long names. Scheduling a meeting is still a personal task.
  const arranged = /^[\s,，:：]*(?:(?:请|帮我|给我|麻烦你?|明确)\s*)*安排\s*/u.exec(task)
  if (arranged) {
    const rest = task.slice(arranged[0].length).toLowerCase()
    if (members.some(member => member.id !== speaker.id && rest.startsWith(member.name.toLowerCase()) &&
      /^(?:\s|[、,，]|和|与|及|负责|完成|实现|开发|测试|审查|去)/u.test(rest.slice(member.name.length)))) return false
  }
  const dispatch = /^[\s,，:：]*(?:(?:请|帮我|给我|麻烦你?)\s*)*(?:先?(?:私下|私信|请教|转交|公开接力|接力)|派工|派发|分工|分配给|安排.{0,12}(?:人|成员|团队|去做)|委托|让(?:团队|成员|其他人)|(?:please\s+)?(?:delegate|assign|coordinate the team|ask the team|hand off|consult)\b)/iu
  return !dispatch.test(task)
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

export function reviewAssignment(text: string, members: BotRecord[], limit = 1) {
  const mentions = extractExplicitRoomMentions(text, members)
  const [owner, reviewer] = mentions
  if (!owner || !reviewer || mentions.length !== 2 || !isDirectAssignment(text, mentions, true)) {
    throw new CeteError('请在开头依次 @ 执行人和验收人，选择两位不同的群成员。', 'CETE_INVALID_ARGS')
  }
  let objective = text.trimStart()
  for (const member of mentions) objective = afterName(objective.slice(member.name.length + 1)).replace(/^[\s,，:：]+/, '')
  if (!objective || objective.startsWith('@') || !Number.isInteger(limit) || limit < 0 || limit > 3) {
    throw new CeteError('请在两位成员后写明任务要求，自动返工可选 0 到 3 次。', 'CETE_INVALID_ARGS')
  }
  roomCriteria(objective)
  requireCommandSupport(parseChecks(objective), owner.mode === 'agent' && owner.modelConfig.source !== 'custom')
  return { owner, reviewer, objective, limit }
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
    'Return only {"speakers":["BotID"]} using roster IDs in speaking order. Select the smallest set of public speakers that fulfills the request.',
    'For one deliverable or a follow-up choose one owner with the right capability. Respect direct assignments. For a chain choose the first owner; private consultations, quotes, attribution and exclusions do not invite public replies.',
    'When distinct contributions are requested, include each relevant specialist, even if identified by role rather than name. For closure needing no reply return {"speakers":[]}.',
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
  let parsed: { speakers?: unknown; responseOwner?: unknown; recipients?: unknown }
  try {
    parsed = JSON.parse(jsonMatch[0]) as { speakers?: unknown; responseOwner?: unknown; recipients?: unknown }
  } catch {
    return undefined
  }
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

/**
 * Semantic routing for messages that address nobody, or only talk about a member.
 * Uses a tiny structured LLM call to choose which member(s) should respond, falling back
 * to one active owner or the first member on unparseable output or error.
 */
export async function routeRoomSpeakers(
  services: SpeakerServices,
  room: BotRecord,
  allMembers: BotRecord[],
  userText: string,
  hostToolNames: ReadonlySet<string>,
  cfg: ResolvedCeteConfig,
  signal: AbortSignal,
  mentioned: BotRecord[],
  sessionId?: string,
): Promise<BotRecord[]> {
  if (!allMembers.length) return []
  const fallback = () => {
    if (mentioned.length) return mentioned
    const active = services.tasks.listTasks({ preview: true, conversationId: room.id, sessionId, status: 'active', limit: 20 })
      .find(task => task.mode !== 'sync' && allMembers.some(member => member.id === task.ownerId))
    return [allMembers.find(m => m.id === active?.ownerId) ?? allMembers[0]!]
  }
  const llm = safeGetService<LlmRuntime>(services.ctx, 'llm')
  if (!llm) return fallback()

  const { controller, cleanup } = combineSignals(signal, 12_000)
  try {
    const route = await resolveModelRoute(
      services.ctx,
      { modelConfig: { source: 'dsh', maxTokens: 200, temperature: 0 } },
      cfg, { purpose: 'routing' },
    ).catch(() => resolveModelRoute(services.ctx, allMembers[0]!, cfg, { room }))
    if (route.source !== 'dsh') return fallback()

    const { system, prompt } = buildRoutingPrompt(room, allMembers, hostToolNames, userText,
      services.maintenance.forPrompt(room.id, services.store.getMessages(historyTarget(room.id, sessionId), { limit: 5 })))
    route.meter = services.usage.meter(route, { room: room.id, session: sessionId ?? legacySessionId(room.id), kind: 'routing' })
    const out = await services.chatRunner.run(
      route,
      system,
      [{ role: 'user', content: prompt }],
      controller.signal,
    )
    return parseSpeakers(out.text, allMembers) ?? fallback()
  } catch (err) {
    if (signal.aborted) throw err
    return fallback()
  } finally {
    cleanup()
  }
}
