import { parseChecks, requireCommandSupport } from '../tasks/delivery-audit.ts'
import { roomCriteria, validReworkLimit } from '../tasks/acceptance.ts'
import { CeteError } from '../errors.ts'
import { forbidsShell, getDeniedAgentTools } from '../turns/agent-tool-policy.ts'
import { planTools } from '../turns/plan.ts'
import { shellTools } from '@cete/contracts/permissionIssues.ts'
import { redactSecrets } from '@cete/contracts/secret-patterns.ts'
import { branchableMessageIds } from '@cete/contracts/sessions/branch.ts'
import { historyTarget, legacySessionId } from '@cete/contracts/sessions/catalog.ts'
import type { BotRecord, MessageRecord } from '@cete/contracts/types.ts'
import type { ResolvedCeteConfig } from '../config.ts'
import { connectedModel, listModels, resolveModelRoute, roomModelChoice, type ModelCatalog } from '../model-routing.ts'
import { confidential, restrictHistory, withdrawing } from '../memory/coda/decision.ts'
import { resolveEffectivePermission } from '../context/workspace.ts'
import { sessionWorkspace } from '@cete/contracts/sessions/workspace.ts'
import type { SpeakerServices } from '../turns/speaker.ts'
import type { CollaborationContext } from '../tasks/executor.ts'
import type { CeteStore } from '../store.ts'
import { combineSignals } from '../watchdog.ts'
import { clip } from '../text.ts'

import { afterName, extractExplicitRoomMentions, isDirectAssignment } from '@cete/contracts/mentions.ts'
import { maskQuotedText, planRoomReply } from '@cete/contracts/speaker-plan.ts'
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

/** Roles can change while routing, waiting for a turn, or composing a handoff.
 * Refresh permissions, retaining only contacts authorized at the start of this turn. */
export function refreshRoomMember(store: Pick<CeteStore, 'listBots'>, context: CollaborationContext, target: BotRecord,
  contact?: { senderId: string; tool: 'cete_dm' | 'cete_handoff' | 'cete_delegate_async' }) {
  if (!context.room) return target
  const bots = store.listBots()
  const room = bots.find(bot => bot.kind === 'room' && bot.id === context.conversationId)
  const members = new Map(bots.filter(bot => bot.kind === 'bot' && room?.memberIds.includes(bot.id)).map(bot => [bot.id, bot]))
  const member = members.get(target.id)
  const sender = contact && members.get(contact.senderId)
  if (!room || room.id !== context.room.id || !member || (contact && (!sender || sender.deniedTools?.includes(contact.tool)
      || (contact.tool === 'cete_delegate_async' && sender.deniedTools?.includes('cete_dm'))))) {
    throw new CeteError('会话、任务成员或上游任务已不可用。', 'CETE_INVALID_ARGS')
  }
  context.room = room
  context.peers = context.peers.flatMap(peer => members.get(peer.id) ?? [])
  return member
}

interface BotCapabilityProfile {
  summary: string
  hasWeb: boolean
  hasShell: boolean
}

type RosterMember = BotRecord & {
  externalTools?: boolean
  planning?: boolean
  noShell?: boolean
  canUseTool?: (name: string) => boolean | undefined
  reasoningEffort?: string
  unavailable?: boolean
}

/** Routing and teammate suggestions use the same session permissions and room model.
 * These projections are only for prompts. The live tool registry enforces access. */
export function rosterForPrompt(services: Pick<SpeakerServices, 'ctx' | 'store'>, cfg: ResolvedCeteConfig,
  members: BotRecord[], room?: BotRecord, sessionId?: string, { catalog, noShell }: { catalog?: ModelCatalog; noShell?: boolean } = {}) {
  const session = room && services.store.getSession(room.id, sessionId)
  const folders = room && sessionWorkspace(room, session)
  const planning = session?.planMode === true
  const roster: RosterMember[] = members.map(bot => {
    const model = catalog && bot.modelConfig.source !== 'custom' ? connectedModel(bot, cfg, catalog, room) : undefined
    const provider = model?.provider || roomModelChoice(bot, room)?.provider || bot.modelConfig.provider || cfg.defaultProvider || ''
    const externalTools = services.ctx.supportsCeteTools?.(provider) === false
    const permissionPreset = folders?.cwd && !folders.writeCwds.length
      ? 'read-only' : resolveEffectivePermission(bot, session, !!room)
    return {
      ...bot, permissionPreset, externalTools, planning, noShell,
      canUseTool: name => services.ctx.canUseTool?.(bot.id, name, permissionPreset === 'read-only'),
      reasoningEffort: model?.effort ?? model?.selected?.reasoning?.defaultEffort,
      unavailable: model?.roomModelUnavailable || model?.selected?.available === false,
    }
  })
  return { roster, planning }
}

export function speakerCapabilityHint(bot: RosterMember): string {
  if (bot.externalTools && bot.mode === 'agent') return 'external agent, tools unconfirmed'
  return bot.mode === 'agent' && bot.modelConfig.source !== 'custom'
    ? 'the tools mounted in this turn'
    : 'Chat · conversation only (no web search, terminal or file tools)'
}

const labeledTools = new Set(['web_search', 'web_fetch', 'glob', 'read', 'write', 'edit', 'command_output', ...shellTools])

export function describeBotCapabilities(
  bot: RosterMember,
  hostToolNames: ReadonlySet<string>,
): BotCapabilityProfile {
  if (bot.mode !== 'agent' || bot.modelConfig.source === 'custom' || bot.externalTools) {
    return {
      summary: speakerCapabilityHint(bot),
      hasWeb: false,
      hasShell: false,
    }
  }
  const denied = new Set(getDeniedAgentTools(bot, bot.noShell))
  const available = (name: string) => {
    if (!hostToolNames.has(name) || denied.has(name) || (bot.planning && !planTools.has(name))) return false
    if (denied.has('read') && (name === 'grep' || name === 'git_diff')) return false
    const granted = bot.canUseTool?.(name)
    return name.startsWith('ext_') ? bot.permissionPreset !== 'read-only' && granted === true : granted !== false
  }
  const hasWeb = available('web_search')
  const hasShell = bot.permissionPreset !== 'read-only' && shellTools.some(available)
  const caps: string[] = []
  if (hasWeb) caps.push('web search')
  if (available('web_fetch')) caps.push('reading a given URL')
  if (hasShell) caps.push('terminal')
  if (available('glob')) caps.push('finding files')
  if (available('read')) caps.push('reading files')
  if (available('write')) caps.push('writing files')
  if (available('edit')) caps.push('editing files')
  // A host can offer specialist tools. Show just the identifiers of tools this member can use.
  const tools = [...hostToolNames].filter(name => !labeledTools.has(name) && !name.startsWith('cete_')
    && /^[a-zA-Z0-9_-]{1,64}$/.test(name) && available(name))
  if (tools.length) caps.push('tools: ' + tools.slice(0, 12).join(', '))
  const summary = caps.length > 0
    ? `Agent · ${caps.join(', ')}`
    : 'Agent · tools not confirmed, use those mounted in the session'
  return { summary, hasWeb, hasShell }
}

function communication(bot: RosterMember) {
  if (bot.planning || bot.externalTools || bot.modelConfig.source === 'custom' || bot.deniedTools?.includes('cete_dm')) return 'none'
  return bot.noShell || bot.deniedTools?.includes('cete_delegate_async') ? 'consult' : 'delegate'
}

export function communicationProfile(bot: RosterMember): string {
  return { none: 'cannot consult or delegate', consult: 'can consult, cannot delegate', delegate: 'can consult and delegate' }[communication(bot)]
}

// Limit this to standalone prohibitions. Quoted examples do not set policy.
export function forbidsPublicHandoff(text: string): boolean {
  return /(?:^|[。！；，,.!;\n]|^@[^\s]+\s+)\s*(?:(?:请)?(?:不要|禁止|别)(?:公开)?接力|(?:please\s+)?(?:do not|don['’]t|never)\s+hand off|no (?:public )?handoff)(?=\s*(?:$|[。！；，,.!;\n]))/iu.test(maskQuotedText(text))
}

/** A single leading address gives the named member the job unless the user asks for delegation. */
export function isSoloAssignment(text: string, speaker: BotRecord, members: BotRecord[]): boolean {
  const mentions = extractExplicitRoomMentions(maskQuotedText(text), members)
  if (mentions[0]?.id !== speaker.id || !isDirectAssignment(text, mentions)) return false
  const task = maskQuotedText(text.trimStart().slice(speaker.name.length + 1)).replace(/^[\s,，:：]+/u, '')
  // Chat can relay a question by default. An explicit solo request removes contact tools in either mode.
  if (/(?:^|[。！；，,.!;\n])\s*(?:(?:请)?(?:不要|禁止|别)(?:派工|委托|找其他人)|(?:please\s+)?(?:do not|don['’]t|never)\s+delegate|work alone)(?=\s*(?:$|[。！；，,.!;\n]))/iu.test(task)) return true
  if (speaker.mode === 'chat') return false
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
  if (!owner || !reviewer || mentions.length !== 2 || !isDirectAssignment(text, mentions, true)
      || planRoomReply(text, mentions).excluded.size) {
    throw new CeteError('请在开头依次 @ 执行人和验收人，选择两位不同的群成员。', 'CETE_INVALID_ARGS')
  }
  let objective = text.trimStart()
  for (const member of mentions) objective = afterName(objective.slice(member.name.length + 1)).replace(/^[\s,，:：]+/, '')
  if (!objective || objective.startsWith('@') || !validReworkLimit(limit)) {
    throw new CeteError('请在两位成员后写明任务要求，自动返工可选 0 到 3 次。', 'CETE_INVALID_ARGS')
  }
  roomCriteria(objective)
  requireCommandSupport(parseChecks(objective), owner.mode === 'agent' && owner.modelConfig.source !== 'custom')
  return { owner, reviewer, objective, limit }
}

export function validateSequence(text: string, members: BotRecord[]): void {
  const mentions = extractExplicitRoomMentions(text, members)
  if (mentions.length < 2 || !isDirectAssignment(text, mentions, true)
      || mentions.length - planRoomReply(text, mentions).excluded.size < 2) {
    throw new CeteError('请在消息开头按执行顺序 @ 至少两名成员。', 'CETE_INVALID_ARGS')
  }
}

/** Missing or private prompts withhold their replies too. Only share the message text. */
export function publicRoomMessages(messages: MessageRecord[]) {
  const eligible = branchableMessageIds(messages)
  let withheld = false
  return messages.filter(message => {
    if (message.role === 'user') withheld = confidential.test(message.text) || withdrawing(message.text)
    return !withheld && eligible.has(message.id)
  })
}

export function buildRoutingPrompt(
  room: BotRecord,
  allMembers: RosterMember[],
  hostToolNames: ReadonlySet<string>,
  userText: string,
  history: MessageRecord[],
  activeLead?: string,
) {
  const roster = allMembers.map((m) => {
    const caps = describeBotCapabilities(m, hostToolNames)
    const desc = m.description ? ` — ${m.description}` : ''
    const reasoning = m.reasoningEffort ? ` · reasoning effort: ${m.reasoningEffort}` : ''
    return `- ${m.name} [${m.id}] (${caps.summary})${desc} · ${communicationProfile(m)}${reasoning}`
  }).join('\n')

  const recent = publicRoomMessages(history.slice(0, -1))
    .slice(-4)
    .map(m => `${m.role === 'user' ? 'User' : (m.senderName || 'Bot')}: ${clip(redactSecrets(m.text), 160)}`)
    .join('\n')

  const system = [
    `You are a silent message router for team room "${room.name}".`,
    'Return only {"speakers":["BotID"]} using roster IDs in speaking order. Select the smallest set of public speakers that fulfills the request.',
    'Respect direct assignments. Decide whether the user needs a single specialist or a coordinated outcome. For a project spanning different responsibilities, choose one capable organizer to own delivery and delegate, even if a specialist has to make the edits. Prefer a specialist for self-contained work. Judge by responsibilities, tools and reasoning settings. Names do not grant abilities.',
    ...(activeLead ? [`For a follow-up to the quoted request prefer its active lead [${activeLead}].`] : []),
    'For an explicit handoff choose the first speaker. Private consultations, quotes, attribution and exclusions do not invite public replies. Select multiple speakers only for distinct public contributions, including ones requested by role. For closure needing no reply return {"speakers":[]}.',
    '',
    'Roster:',
    roster,
  ].join('\n')

  const prompt = recent
    ? `Recent context:\n${recent}\n\nLatest user message:\n${userText}`
    : `Latest user message:\n${userText}`

  return { system: redactSecrets(system), prompt: redactSecrets(prompt) }
}

// An empty array is an explicit decision to stay silent. Undefined triggers the caller's fallback.
export function parseSpeakers(response: string, allMembers: BotRecord[]): BotRecord[] | undefined {
  const cleaned = response.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
  const jsonMatch = /\{[\s\S]*\}/.exec(cleaned)
  if (!jsonMatch) return undefined
  let parsed: { speakers?: unknown }
  try {
    parsed = JSON.parse(jsonMatch[0])
  } catch {
    return undefined
  }
  if (!Array.isArray(parsed.speakers)) return undefined
  if (!parsed.speakers.length) return []

  const picked: BotRecord[] = []
  const seen = new Set<string>()
  for (const rawName of parsed.speakers) {
    if (typeof rawName !== 'string') continue
    const norm = rawName.replace(/^@+/, '').trim().toLowerCase()
    if (!norm) continue
    const found = allMembers.find(m => m.id.toLowerCase() === norm) ?? allMembers.find(m => m.name.toLowerCase() === norm)
    if (found && !seen.has(found.id)) {
      seen.add(found.id)
      picked.push(found)
    }
  }
  return picked.length > 0 ? picked : undefined
}

/**
 * Semantic routing for messages that address nobody, or only talk about a member.
 * Only a single quoted request can identify the lead of ongoing work. This
 * selects a speaker, never a task to edit or resume.
 */
export async function routeRoomSpeakers(
  services: SpeakerServices,
  room: BotRecord,
  allMembers: BotRecord[],
  message: MessageRecord,
  hostToolNames: ReadonlySet<string>,
  cfg: ResolvedCeteConfig,
  signal: AbortSignal,
  sessionId?: string,
): Promise<BotRecord[]> {
  if (!allMembers.length) return []
  const target = historyTarget(room.id, sessionId)
  const { text: userText, replyTo, moreQuotes } = message
  const useHistory = !restrictHistory(userText) && !withdrawing(userText) && !message.dmFromBotId && !message.dmFromBotName
  const quoted = useHistory && replyTo?.role === 'user' && !moreQuotes?.length
    ? services.store.getMessagesAround(target, replyTo.messageId, 0)?.at(-1) : undefined
  const lead = quoted?.role === 'user' && publicRoomMessages([quoted]).length
    ? services.tasks.activeLead(room.id, sessionId, quoted.id) : undefined
  const catalog = await listModels(services.ctx).catch(() => undefined)
  const { roster: members } = rosterForPrompt(services, cfg, allMembers, room, sessionId, { catalog, noShell: forbidsShell(userText, allMembers) })
  const roster = members.filter(bot => !bot.unavailable)
  const fallback = () => {
    const choice = roster.find(bot => bot.id === lead)
      ?? roster.find(bot => communication(bot) === 'delegate') ?? roster[0]
    return [allMembers.find(bot => bot.id === choice?.id) ?? allMembers[0]!]
  }
  if (!catalog || !roster.length) return fallback()

  const { controller, cleanup } = combineSignals(signal, 12_000)
  try {
    const candidates = allMembers.filter(member => roster.some(bot => member.id === bot.id))
    const route = await resolveModelRoute(
      services.ctx,
      { modelConfig: { source: 'dsh', maxTokens: 200, temperature: 0 } },
      cfg, { purpose: 'routing', catalog },
    ).catch(() => resolveModelRoute(services.ctx, candidates[0]!, cfg, { room, catalog, purpose: 'routing' }))
    if (route.source !== 'dsh') return fallback()

    const history = useHistory ? services.store.getMessagesAround(target, message.id, 4) ?? [] : []
    const { system, prompt } = buildRoutingPrompt(room, roster, hostToolNames, userText,
      services.maintenance.forPrompt(room.id, history), roster.find(bot => bot.id === lead)?.id)
    route.meter = services.usage.meter(route, { room: room.id, session: sessionId ?? legacySessionId(room.id), kind: 'routing' })
    const out = await services.chatRunner.run(
      route,
      system,
      [{ role: 'user', content: prompt }],
      controller.signal,
    )
    return parseSpeakers(out.text, candidates) ?? fallback()
  } catch (err) {
    if (signal.aborted) throw err
    return fallback()
  } finally {
    cleanup()
  }
}
