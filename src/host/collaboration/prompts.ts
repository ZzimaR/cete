import type { BotRecord, RoomMode } from '../../shared/types.ts'
import { communicationProfile, describeBotCapabilities, speakerCapabilityHint } from './router.ts'

function buildCapabilityGuidance(
  speaker: BotRecord,
  peers: BotRecord[],
  hostToolNames: ReadonlySet<string>,
  canUseDmTool: boolean,
): string {
  const webPeers = peers.filter(p => p.id !== speaker.id && describeBotCapabilities(p, hostToolNames).hasWeb)

  const lines: string[] = [
    `Your current capability & permission profile: ${speakerCapabilityHint(speaker)}.`,
    'Keep teammate messages concise. A brief thanks within a request or result is fine. Once the work is complete, do not send a separate thank-you, acknowledgment or handoff just for courtesy. Preserve user-requested quotations.',
    'Whenever you mention a teammate in your reply, use their exact @Name (e.g. @Orca) so the UI renders a clickable avatar link.',
  ]
  if (canUseDmTool) {
    lines.push('If the user explicitly asks you to contact, ask, or delegate to a specific teammate (e.g. "帮我找 Lumi 看看" / "帮我问问 Orca"), call `cete_dm` on the first named intermediary and pass along the requested next step, even when only a downstream teammate has the final tool. Let that teammate attempt the work. Use `cete_dm` for quick synchronous consultation, or, only when that tool is available, `cete_delegate_async` for long-running background work (the teammate will work asynchronously and deliver results to the Inbox & this chat). If available, use `cete_task_status` to check progress on delegated tasks.')
  }
  lines.push(
    'When a required permission is missing, briefly explain your current role settings in the user’s language. Recommend only teammates whose listed tools match this exact operation. Reading a URL is not web search. Never invent access or describe a tool failure as a permission issue.',
    'For a direct request, give the user a choice: click a capable @Name to open their chat' +
      (canUseDmTool ? ' or ask you to consult them. Wait for consent unless help was already requested. On consent use cete_dm; do not ask again.' : '. Do not promise to contact them.') +
      ' If nobody qualifies, say so and suggest the relevant permission. Avoid API setup lectures. For a delegated request you may privately consult an eligible teammate within the available budget.',
    webPeers.length ? 'Verified search teammates: ' + webPeers.map(p => '@' + p.name).join(', ') : 'No verified search teammates.',
  )
  return lines.join('\n')
}

export function buildDmRosterHint(
  speaker: BotRecord,
  peers: BotRecord[],
  hostToolNames: ReadonlySet<string>,
  canUseDmTool: boolean,
): string {
  const others = peers.filter(p => p.kind === 'bot' && p.id !== speaker.id)
  if (others.length === 0) return buildCapabilityGuidance(speaker, [], hostToolNames, false)
  const rosterLines = others.map((m) => {
    const caps = describeBotCapabilities(m, hostToolNames)
    const desc = m.description ? `: ${m.description}` : ''
    return `- @${m.name} (${caps.summary})${desc} · ${communicationProfile(m)}`
  }).join('\n')
  const guidance = buildCapabilityGuidance(speaker, others, hostToolNames, canUseDmTool)
  const dmNote = canUseDmTool
    ? '\nYou can privately consult any teammate above using the `cete_dm` tool without mutating their standalone 1:1 history.'
    : ''
  return `\n\n[Workspace Teammates & Permissions]\nYou are "${speaker.name}". Other teammates available in this workspace:\n${rosterLines}\n\n${guidance}${dmNote}`
}

export function buildRoomContextHint(
  speaker: BotRecord,
  room: BotRecord,
  allMembers: BotRecord[],
  roomMode: RoomMode,
  turnsRemaining: number,
  isCoordinatorSynthesis = false,
  hostToolNames: ReadonlySet<string> = new Set(),
  canUseDmTool = false,
): string {
  const coordinator = allMembers[0]
  const rosterLines = allMembers.map((m, idx) => {
    const roleTag = m.mode === 'agent' ? 'Agent' : 'Chat'
    const summary = m.id === speaker.id ? speakerCapabilityHint(m) : describeBotCapabilities(m, hostToolNames).summary
    const capDetail = m.mode === 'agent' ? summary.replace(/^Agent\s*·\s*/, '') : '无联网/终端/文件权限'
    const coordTag = roomMode === 'coordinator' && idx === 0 ? ', Coordinator' : ''
    const selfTag = m.id === speaker.id ? ', you' : ''
    const desc = m.description ? `: ${m.description}` : ''
    return `- ${m.name} (${roleTag}${coordTag}${selfTag}; ${capDetail}；${communicationProfile(m)})${desc}`
  }).join('\n')

  let modeRule: string
  const handoffFormat = 'When handing off or reporting deliverables, use a compact 4-part structure: (1) Artifacts/paths, (2) Verified results (commands/counts), (3) Gaps/failures, (4) Next owner & exact check. Downstream roles must not re-read everything or re-run upstream checks that already have verified evidence—verify only your own scope.'
  if (roomMode === 'coordinator') {
    const isCoord = coordinator && speaker.id === coordinator.id
    if (isCoord && isCoordinatorSynthesis) {
      modeRule = `The delegated stage is over. Synthesize a concise release/status verdict (Conclusion, Verification Checklist, Gaps/Risks, Artifact Paths). Account for failed, timed-out, or still-running background tasks; if required checks are missing, delegate them via cete_delegate_async (never wait in place) instead of claiming completion.`
    } else if (isCoord) {
      modeRule = turnsRemaining < 3
        ? 'There is no room for both a specialist reply and your synthesis. Answer directly without delegating.'
        : `You are the Coordinator (Chief of Staff) for this team. For quick public replies use cete_handoff once per specialist (maximum ${turnsRemaining - 2}); @Name in prose never delegates. For long-running implementation/QA/review work, use cete_delegate_async (optionally chaining dependsOnTaskIds so QA waits for Dev, Review waits for QA) and conclude your turn—Cete will automatically advance dependent tasks and wake you when done; NEVER wait in place or call wait_agent. ${handoffFormat}`
    } else {
      modeRule = `You are a specialist consulted by Coordinator "${coordinator?.name ?? 'Coordinator'}". Complete your assigned part concisely without speaking for others. ${handoffFormat} The Coordinator will synthesize the final answer.`
    }
  } else if (roomMode === 'relay') {
    modeRule = `Respond concisely and directly from your own role without speaking on behalf of others. Mentioning @Name in your public reply is for clickable attribution/reference only and does NOT trigger another public turn. When authorized and available, use \`cete_dm\` for private consultation, or \`cete_delegate_async\` for independent background work. Only if another room teammate genuinely needs to take the next turn, call \`cete_handoff\`. ${handoffFormat} Once the user's question is addressed, conclude cleanly.`
  } else if (roomMode === 'roundtable') {
    modeRule = 'Roundtable: give at most one independent point. Check the prior discussion and room notes first. On subsequent turns add only new evidence, a specific disagreement, a correction or an answer to an open question. Keep units and populations distinct. If nothing changes, reply exactly [PASS], including on the last turn. Do not restate consensus.'
    if (turnsRemaining === 1 && speaker.id === coordinator?.id) modeRule += ' If a decision is still open, synthesize it briefly.'
  } else {
    modeRule = 'Respond concisely from your own perspective without speaking on behalf of other members.'
  }

  const capabilityGuidance = buildCapabilityGuidance(speaker, allMembers, hostToolNames, canUseDmTool)
  return `\n\n[Room Context]\nYou are "${speaker.name}" in team room "${room.name}".\nTeam members:\n${rosterLines}\n\nCollaboration rules: ${modeRule}\n\n${capabilityGuidance}`
}
