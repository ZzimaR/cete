import type { BotRecord, CompactionSummary, MessageRecord, PublicAttachment } from '../../shared/types.ts'
import type { ChatHistoryItem } from '../turns/types.ts'
import { buildAttachmentContext } from './attachments.ts'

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
}

export function buildConversationEntries(
  store: Parameters<typeof buildAttachmentContext>[0],
  messages: readonly MessageRecord[],
  input: {
    speaker: BotRecord
    isRoom: boolean
    currentUserMessageId: string
    compaction?: CompactionSummary | null
  },
): ConversationEntry[] {
  const { speaker, isRoom, currentUserMessageId, compaction } = input
  const recent = compaction && compaction.upToSeq > 0
    ? (() => {
        const after = messages.filter(m => m.seq > compaction.upToSeq)
        return after.length > 0 ? after : messages.slice(-4)
      })()
    : messages
  const out: ConversationEntry[] = []
  for (const msg of recent) {
    if ((msg.status === 'error' || msg.status === 'aborted') && !msg.text) continue
    const attContext = msg.attachments?.length ? buildAttachmentContext(store, msg.attachments) : ''
    const combined = [msg.text, attContext].filter(Boolean).join('\n\n')
    if (!combined) continue

    const images = msg.attachments?.filter(a => a.isImage)
    if (msg.role === 'user') {
      const prefix = msg.dmFromBotName ? `[来自同事 ${msg.dmFromBotName} 的私信]: ` : ''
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

export function buildChatHistory(input: ConversationPromptInput): ChatHistoryItem[] {
  const { entries, speaker, isRoom, originalTaskContent, replyToBotName, compaction } = input
  const summaryItem: ChatHistoryItem[] = compaction?.summary
    ? [{
        role: 'user',
        content: `[早期对话压缩摘要（已压缩 ${compaction.summarizedCount} 条历史消息，截至 #${compaction.upToSeq}）]\n${compaction.summary}`,
      }]
    : []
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

  const out: ChatHistoryItem[] = [
    ...summaryItem,
    ...entries.map((e) => {
      if (e.kind === 'self') return { role: 'assistant' as const, content: e.content }
      if (e.kind === 'peer') return { role: 'user' as const, content: `[Teammate ${e.authorName}]: ${e.content}`, ...(e.images?.length ? { images: e.images } : {}) }
      return { role: 'user' as const, content: `[User]: ${e.content}`, ...(e.images?.length ? { images: e.images } : {}) }
    }),
  ]

  const last = entries.at(-1)
  if (last?.kind === 'peer' || input.assignment) {
    const handoff = replyToBotName ? ` (@${replyToBotName} handed off to you.)` : ''
    const assignment = input.assignment ? `\n\nTeammate assignment: ${input.assignment}` : ''
    out.push({
      role: 'user',
      content: `[Turn cue for ${speaker.name}]: Respond to the User's original request while accounting for the teammate replies above.${handoff}\nOriginal user request:\n${originalTaskContent}${assignment}`,
    })
  }
  return out
}

export function buildAgentPrompt(input: ConversationPromptInput): string {
  const { entries, speaker, isRoom, originalTaskContent, replyToBotName, compaction } = input
  if (!isRoom && entries.length <= 1 && !compaction?.summary) {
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
    sections.push(`Teammate replies so far in this turn:\n${peerLines.join('\n\n')}${handoff}`)
  }

  if (input.assignment) sections.push(`Teammate assignment: ${input.assignment}`)
  return sections.join('\n\n')
}
