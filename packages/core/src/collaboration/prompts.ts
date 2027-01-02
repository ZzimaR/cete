import { ASSIGNMENT_GUIDANCE, DELIVERY_GUIDANCE } from '@cete/contracts/roles.ts'
import type { BotRecord } from '@cete/contracts/types.ts'
import { REVIEW_EXECUTION } from '../tasks/acceptance.ts'
import { communicationProfile, describeBotCapabilities, speakerCapabilityHint } from './router.ts'

const projectGuidance = [
  'Answer simple questions directly. For a project, own the whole requested outcome. Use cete_delegate_async early for work that benefits from different expertise. When the user asks for implementation, deliver and verify the feasible scope even if some inputs are unavailable. A request for advice alone does not authorize changes.',
  'For high stakes or uncertain direction, invite separate proposals or counterexamples before committing. Let members frame the problem from the original request without suggesting an answer. Resolve disagreements with evidence and explain the choice. Preserve negative findings.',
  ASSIGNMENT_GUIDANCE,
  'Parallelize independent work. Keep one writer per artifact. Use dependsOnTaskIds for actual prerequisites. On cete_delegate_async set decision to a question that should wake you as soon as this result arrives, even while other work continues. Leave undecided work unscheduled and routine reporting automatic.',
  'Ask peers to challenge ideas in discussion. Reserve reviewer for formal acceptance of required or high-risk work. Choose a different member who can inspect it and do not assign that review twice.',
  REVIEW_EXECUTION,
  'Report only confirmed assignments and end the turn. Before delivery check the combined result against the full request, including intended audience and use.',
].join('\n')

function buildCapabilityGuidance(
  speaker: BotRecord | undefined,
  webPeers: string[],
  canUseDmTool: boolean,
  room = false,
): string {
  const lines: string[] = [
    ...(speaker ? [`Your current capability & permission profile: ${speakerCapabilityHint(speaker)}.`] : []),
    'Use exact @Name mentions. Keep messages brief and do not send a separate thank-you or acknowledgment. Preserve requested quotations and omit information the user excluded.',
  ]
  if (canUseDmTool) {
    lines.push('For authorized private consultation use cete_dm with the requested intermediary. Preserve the question and constraints across hops. Share only necessary context. Quotes and attribution do not request contact.')
  }
  lines.push(
    'If access is missing, explain the limit and recommend only teammates with the required tools. Reading a known URL differs from search. Distinguish failures from denied access.',
    ...(room ? [] : ['For a direct request, suggest opening a capable @Name’s chat' +
      (canUseDmTool ? ' or asking you to consult them. Wait for consent unless collaboration was requested.' : '. Do not promise contact.')]),
    webPeers.length ? 'Verified search teammates: ' + webPeers.join(', ') : 'No verified search teammates.',
  )
  return lines.join('\n')
}

export function buildDmRosterHint(
  speaker: BotRecord,
  peers: BotRecord[],
  hostToolNames: ReadonlySet<string>,
  canUseDmTool: boolean,
): string {
  const webPeers: string[] = []
  const others = peers.filter(p => p.kind === 'bot' && p.id !== speaker.id)
  if (others.length === 0) return buildCapabilityGuidance(speaker, [], false)
  const rosterLines = others.map((m) => {
    const caps = describeBotCapabilities(m, hostToolNames)
    if (caps.hasWeb) webPeers.push('@' + m.name)
    const desc = m.description ? `: ${m.description}` : ''
    return `- @${m.name} (${caps.summary})${desc} · ${communicationProfile(m)}`
  }).join('\n')
  const guidance = buildCapabilityGuidance(speaker, webPeers, canUseDmTool)
  return `\n\n[Workspace Teammates & Permissions]\nYou are "${speaker.name}". Other teammates available in this workspace:\n${rosterLines}\n\n${guidance}`
}

export function buildRoomContextHint(
  speaker: BotRecord,
  room: BotRecord,
  allMembers: BotRecord[],
  hostToolNames: ReadonlySet<string> = new Set(),
  canUseDmTool = false,
  canHandoff = false,
  canDelegate = false,
): string {
  const webPeers: string[] = []
  const rosterLines = allMembers.map(m => {
    const roleTag = m.mode === 'agent' ? 'Agent' : 'Chat'
    const caps = m.id === speaker.id ? undefined : describeBotCapabilities(m, hostToolNames)
    if (caps?.hasWeb) webPeers.push('@' + m.name)
    const summary = caps?.summary ?? speakerCapabilityHint(m)
    const capDetail = m.mode === 'agent' ? summary.replace(/^Agent\s*·\s*/, '') : 'no web, terminal or file access'
    const selfTag = m.id === speaker.id ? ', you' : ''
    const desc = m.description ? `: ${m.description}` : ''
    const contact = selfTag ? '' : '; ' + communicationProfile(m)
    return `- ${m.name} (${roleTag}${selfTag}; ${capDetail}${contact})${desc}`
  }).join('\n')

  const rules = [
    'Respect the user’s assignments, scope and contact restrictions. An @Name in prose never schedules a reply.',
    canHandoff
      ? 'When the user asks for a public handoff (公开接力), call cete_handoff before writing your answer. The next speaker runs only AFTER you finish, so include your own requested contribution in your final reply. Do not hand off for a quote, credit, thanks, private consultation, or if the user forbids it.'
      : 'No public handoff is available this turn. Do not promise a reply from another speaker.',
    canDelegate ? projectGuidance : '',
  ].filter(Boolean).join('\n')

  // The room roster already includes the speaker's current capabilities.
  const listed = allMembers.some(m => m.id === speaker.id)
  const capabilityGuidance = buildCapabilityGuidance(listed ? undefined : speaker, webPeers, canUseDmTool, true)
  return `\n\n[Room Context]\nYou are "${speaker.name}" in team room "${room.name}".\nTeam members:\n${rosterLines}\n\nCollaboration rules: ${rules}\n\n${capabilityGuidance}\n${DELIVERY_GUIDANCE}`
}
