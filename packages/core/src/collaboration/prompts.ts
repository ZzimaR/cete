import { ASSIGNMENT_GUIDANCE, DELIVERY_GUIDANCE } from '@cete/contracts/roles.ts'
import type { BotRecord } from '@cete/contracts/types.ts'
import { communicationProfile, describeBotCapabilities, speakerCapabilityHint } from './router.ts'

function buildCapabilityGuidance(
  speaker: BotRecord | undefined,
  webPeers: string[],
  canUseDmTool: boolean,
): string {
  const lines: string[] = [
    ...(speaker ? [`Your current capability & permission profile: ${speakerCapabilityHint(speaker)}.`] : []),
    'Keep teammate messages concise. A brief thanks within a request or result is fine. Once the work is complete, do not send a separate thank-you, acknowledgment or handoff just for courtesy. Preserve user-requested quotations.',
    'Follow the latest agreed requirements. If the user excludes information, omit it even from corrections, explanations and quotes.',
    'Whenever you mention a teammate in your reply, use their exact @Name (e.g. @Orca) so the UI renders a clickable avatar link.',
  ]
  if (canUseDmTool) {
    lines.push('For background requests use cete_delegate_async. For synchronous private consultation use cete_dm, starting with the requested intermediary. For relayed questions, preserve the wording and constraints across hops. Do not invent a source or add deliverables. Include only relevant current context. Quotes and attribution do not request contact.')
  }
  lines.push(
    'When a required permission is missing, briefly explain your current role settings in the user’s language. Recommend only teammates whose listed tools match this exact operation. Reading a URL is not web search. Never invent access or describe a tool failure as a permission issue.',
    'For a direct request, give the user a choice: click a capable @Name to open their chat' +
      (canUseDmTool ? ' or ask you to consult them. Wait for consent unless collaboration was requested. On consent use cete_dm directly.' : '. Do not promise to contact them.') +
      ' If nobody qualifies, say so. For delegated work consult a capable teammate within budget.',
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
    return `- ${m.name} (${roleTag}${selfTag}; ${capDetail}; ${communicationProfile(m)})${desc}`
  }).join('\n')

  const rules = [
    'Complete your part directly. Consult a teammate only if their distinct expertise or access would materially change the answer and contact is authorized. An @Name in prose never schedules a reply.',
    canHandoff
      ? 'When the user asks for a public handoff (公开接力), call cete_handoff before writing your answer. The next speaker runs only AFTER you finish, so include your own requested contribution in your final reply. Do not hand off for a quote, credit, thanks, private consultation, or if the user forbids it.'
      : 'No public handoff is available this turn. Do not promise a reply from another speaker.',
    canUseDmTool || canHandoff ? ASSIGNMENT_GUIDANCE : '',
  ].filter(Boolean).join(' ')

  // The room roster already includes the speaker's current capabilities.
  const listed = allMembers.some(m => m.id === speaker.id)
  const capabilityGuidance = buildCapabilityGuidance(listed ? undefined : speaker, webPeers, canUseDmTool)
  return `\n\n[Room Context]\nYou are "${speaker.name}" in team room "${room.name}".\nTeam members:\n${rosterLines}\n\nCollaboration rules: ${rules}\n\n${capabilityGuidance}\n${DELIVERY_GUIDANCE}`
}
