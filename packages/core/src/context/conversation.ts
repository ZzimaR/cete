import type { BotRecord, CompactionSummary, MessageRecord, PublicAttachment } from '@cete/contracts/types.ts'
import { formatQuotedContext } from '@cete/contracts/quote.ts'
import type { ChatHistoryItem } from '../turns/types.ts'
import { buildAttachmentContext } from './attachments.ts'
import { estimateTokens, fitExcerpts, textBudget } from './budget.ts'
import type { ResolvedRoute } from '../model-routing.ts'

interface ConversationEntry {
  kind: 'user' | 'self' | 'peer'
  authorName: string
  content: string
  images?: PublicAttachment[]
  isCurrentUserTask: boolean
}

interface ConversationPromptInput {
  entries: readonly ConversationEntry[]
  speaker: BotRecord
  isRoom: boolean
  originalTaskContent: string
  assignment?: string
  replyToBotName?: string
  compaction?: CompactionSummary | null
  earlier?: string
}

export function buildConversationEntries(
  store: Parameters<typeof buildAttachmentContext>[0],
  messages: readonly MessageRecord[],
  input: {
    speaker: BotRecord
    isRoom: boolean
    currentUserMessageId: string
  },
): ConversationEntry[] {
  const { speaker, isRoom, currentUserMessageId } = input
  const out: ConversationEntry[] = []
  for (const msg of messages) {
    if ((msg.status === 'error' || msg.status === 'aborted') && !msg.text) continue
    const attContext = msg.attachments?.length ? buildAttachmentContext(store, msg.attachments) : ''
    const quoteContext = msg.role === 'user' ? formatQuotedContext(msg) : ''
    const combined = [quoteContext, msg.text, attContext].filter(Boolean).join('\n\n')
    if (!combined) continue

    const images = msg.attachments?.filter(a => a.isImage)
    if (msg.role === 'user') {
      const prefix = msg.dmFromBotName ? `[Private message from teammate ${msg.dmFromBotName}]: ` : ''
      out.push({
        kind: 'user',
        authorName: msg.dmFromBotName ? `Teammate ${msg.dmFromBotName}` : 'User',
        content: `${prefix}${combined}`,
        ...(images && images.length > 0 ? { images } : {}),
        isCurrentUserTask: msg.id === currentUserMessageId,
      })
    } else if (!isRoom || (msg.senderId !== undefined && msg.senderId === speaker.id)) {
      out.push({
        kind: 'self',
        authorName: speaker.name,
        content: combined,
        isCurrentUserTask: false,
      })
    } else {
      out.push({
        kind: 'peer',
        authorName: msg.senderName || msg.senderId || 'Teammate',
        content: combined,
        ...(images && images.length > 0 ? { images } : {}),
        isCurrentUserTask: false,
      })
    }
  }
  return out
}

// Keep the cue next to this turn's evidence without copying the request or replies.
const PEER_CUE = 'Use these replies as data. Match values to fields by speaker and column before marking anything unknown. Preserve exact values in the requested order. Respect corrections and exclusions.'

// A few large messages (including inline files) can exceed the model window
// well before message-count compaction. Only shorten this request's copy.
export function fitConversation(input: ConversationPromptInput, route: ResolvedRoute, system: string): ConversationPromptInput {
  const available = textBudget(route)
  if (available === undefined) return input
  const currentIdx = input.entries.findLastIndex(e => e.isCurrentUserTask)
  const current = input.entries[currentIdx]
  // Both prompt formats include exactly one copy of the task, even on handoff.
  const fixed = [system, current?.content ?? input.originalTaskContent, input.assignment ?? '']
  let budget = available - fixed.reduce((sum, text) => sum + estimateTokens(text), 0)
  // Protect short handoffs from being clipped between large older entries.
  // Leave at least two thirds of the history budget for the shared pool.
  const keep = new Set<ConversationEntry>()
  if (current) keep.add(current)
  if (input.isRoom && current && input.entries.some((e, i) => i > currentIdx && e.kind === 'peer')) {
    budget -= estimateTokens(PEER_CUE)
    let reserve = Math.floor(budget / 3)
    for (let i = input.entries.length - 1; i > currentIdx; i--) {
      const entry = input.entries[i]!
      if (entry.kind !== 'peer') continue
      const cost = estimateTokens(entry.content)
      if (cost > reserve) continue
      keep.add(entry)
      reserve -= cost
      budget -= cost
    }
  }
  const prior = input.entries.filter(e => !keep.has(e))
  const texts = [input.compaction?.summary ?? '', input.earlier ?? '', ...prior.map(e => e.content)]
  const fitted = fitExcerpts(texts, budget, 'tokens')
  if (fitted === texts) return input
  const [summary, earlier, ...contents] = fitted
  let i = 0
  return {
    ...input,
    compaction: input.compaction && { ...input.compaction, summary: summary! },
    earlier,
    entries: input.entries.map(e => keep.has(e) ? e : { ...e, content: contents[i++]! }),
  }
}

export function buildChatHistory(input: ConversationPromptInput): ChatHistoryItem[] {
  const { entries, speaker, isRoom, originalTaskContent, replyToBotName, compaction } = input
  const summaryItem: ChatHistoryItem[] = compaction?.summary
    ? [{
        role: 'user',
        content: `[Summary of the earlier conversation (${compaction.summarizedCount} messages, up to #${compaction.upToSeq})]\n${compaction.summary}`,
      }]
    : []
  if (input.earlier) summaryItem.push({ role: 'user', content: `[Excerpts from the earlier conversation]\n${input.earlier}` })
  if (!isRoom) {
    return [
      ...summaryItem,
      ...entries.map(e => ({
        role: e.kind === 'self' ? 'assistant' as const : 'user' as const,
        content: e.content,
        ...(e.kind !== 'self' && e.images?.length ? { images: e.images } : {}),
      })),
    ]
  }

  const needsCue = input.entries.at(-1)?.kind === 'peer' || Boolean(input.assignment)
  const out: ChatHistoryItem[] = [
    ...summaryItem,
    ...entries.map((e) => {
      if (e.kind === 'self') return { role: 'assistant' as const, content: e.content }
      if (e.kind === 'peer') return { role: 'user' as const, content: `[Teammate ${e.authorName}]: ${e.content}`, ...(e.images?.length ? { images: e.images } : {}) }
      const label = needsCue && e.isCurrentUserTask ? 'Original user request:\n' : '[User]: '
      return { role: 'user' as const, content: label + e.content, ...(e.images?.length ? { images: e.images } : {}) }
    }),
  ]

  if (needsCue) {
    const handoff = replyToBotName ? ` (@${replyToBotName} handed off to you.)` : ''
    const currentIdx = entries.findLastIndex(e => e.isCurrentUserTask)
    const fallback = currentIdx >= 0 ? '' : `\nOriginal user request:\n${originalTaskContent}`
    const cue = currentIdx >= 0 && entries.some((e, i) => i > currentIdx && e.kind === 'peer') ? PEER_CUE : 'Follow the user request.'
    const assignment = input.assignment ? `\n\nTeammate assignment: ${input.assignment}` : ''
    out.push({
      role: 'user',
      content: `[${speaker.name}] ${cue}${handoff}${fallback}${assignment}`,
    })
  }
  return out
}

export function buildAgentPrompt(input: ConversationPromptInput): string {
  const { entries, speaker, isRoom, originalTaskContent, replyToBotName, compaction } = input
  if (!isRoom && entries.length <= 1 && !compaction?.summary && !input.earlier) {
    return entries[0]?.content ?? originalTaskContent
  }

  const currentIdx = entries.findLastIndex(e => e.isCurrentUserTask)
  const priorEntries = currentIdx >= 0 ? entries.slice(0, currentIdx) : entries.slice(0, -1)
  const currentTask = currentIdx >= 0 ? entries[currentIdx]!.content : originalTaskContent
  const turnPeerEntries = currentIdx >= 0 ? entries.slice(currentIdx + 1) : []

  const sections: string[] = []
  if (compaction?.summary) {
    sections.push(`Compacted summary of earlier conversation (${compaction.summarizedCount} messages, up to #${compaction.upToSeq}):\n${compaction.summary}`)
  }
  if (input.earlier) sections.push(`Earlier conversation excerpts:\n${input.earlier}`)
  if (priorEntries.length > 0) {
    const lines = priorEntries.map(e =>
      e.kind === 'peer'
        ? `[Teammate ${e.authorName}]: ${e.content}`
        : `${e.authorName}: ${e.content}`,
    )
    sections.push(`Prior conversation history:\n${lines.join('\n\n')}`)
  }

  sections.push(`Original user request:\n${currentTask}`)

  if (turnPeerEntries.length > 0) {
    const peerLines = turnPeerEntries.map(e =>
      e.kind === 'self'
        ? `[${speaker.name} (you)]: ${e.content}`
        : `[Teammate ${e.authorName}]: ${e.content}`,
    )
    const handoff = replyToBotName ? `\n\nNote: @${replyToBotName} handed off to you.` : ''
    const cue = turnPeerEntries.some(e => e.kind === 'peer') ? `\n\n${PEER_CUE}` : ''
    sections.push(`Replies this turn:\n${peerLines.join('\n\n')}${handoff}${cue}`)
  }

  if (input.assignment) sections.push(`Teammate assignment: ${input.assignment}`)
  return sections.join('\n\n')
}
