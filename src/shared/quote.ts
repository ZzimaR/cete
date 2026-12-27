import type { MessageQuote, QuotedMessage } from './types.ts'

/** Long enough for a passage the user selected in a reply. */
const MAX_QUOTE_PREVIEW = 1000
const MAX_QUOTE_SENDER = 80
const MAX_QUOTE_ID = 128
/** Passages one message can quote. */
export const MAX_QUOTES = 5

function collapseWhitespace(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim()
}

export function buildQuotePreview(text: string, attachmentNames?: readonly string[]): string {
  const cleaned = collapseWhitespace(
    text
      .replace(/```[\s\S]*?```/g, ' [代码片段] ')
      .replace(/`([^`]+)`/g, '$1'),
  )
  if (cleaned) {
    return cleaned.length <= 160 ? cleaned : `${cleaned.slice(0, 159)}…`
  }
  if (attachmentNames && attachmentNames.length > 0) {
    return `[附件] ${attachmentNames.slice(0, 3).join(', ')}`
  }
  return ''
}

export function sanitizeMessageQuote(raw: unknown): MessageQuote | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const obj = raw as Record<string, unknown>
  const messageId = typeof obj.messageId === 'string' ? obj.messageId.trim() : ''
  const role = obj.role === 'user' || obj.role === 'bot' ? obj.role : undefined
  const senderName = typeof obj.senderName === 'string' ? collapseWhitespace(obj.senderName).slice(0, MAX_QUOTE_SENDER) : ''
  const senderId = typeof obj.senderId === 'string' && obj.senderId.trim()
    ? obj.senderId.trim().slice(0, MAX_QUOTE_ID)
    : undefined
  const previewRaw = typeof obj.preview === 'string' ? collapseWhitespace(obj.preview) : ''
  const preview = previewRaw.length <= MAX_QUOTE_PREVIEW
    ? previewRaw
    : `${previewRaw.slice(0, MAX_QUOTE_PREVIEW - 1)}…`
  if (!messageId || messageId.length > MAX_QUOTE_ID || !role || !senderName || !preview) return undefined
  return {
    messageId,
    role,
    ...(senderId ? { senderId } : {}),
    senderName,
    preview,
  }
}

/** Every passage a message quotes, in the order the user picked them. */
export function quotesOf({ replyTo, moreQuotes = [] }: QuotedMessage): MessageQuote[] {
  return replyTo ? [replyTo, ...moreQuotes] : []
}

export function quoteFields([replyTo, ...moreQuotes]: readonly MessageQuote[]): QuotedMessage {
  return replyTo ? { replyTo, ...(moreQuotes.length ? { moreQuotes } : {}) } : {}
}

/** The same passage twice adds nothing. A full list keeps what is already there. */
export function addQuote(quotes: readonly MessageQuote[], quote: MessageQuote): readonly MessageQuote[] {
  return quotes.length >= MAX_QUOTES || quotes.some(item => item.messageId === quote.messageId && item.preview === quote.preview)
    ? quotes : [...quotes, quote]
}

/** Checked quote fields of an untrusted request. */
export function sanitizeQuotes(raw: { replyTo?: unknown; moreQuotes?: unknown }): QuotedMessage {
  const list = [raw.replyTo, ...(Array.isArray(raw.moreQuotes) ? raw.moreQuotes.slice(0, MAX_QUOTES) : [])]
  return quoteFields(list.flatMap(item => sanitizeMessageQuote(item) ?? [])
    .reduce<readonly MessageQuote[]>(addQuote, []))
}

export function formatQuotedContext(message: QuotedMessage): string {
  return quotesOf(message).flatMap(quote => {
    const sender = collapseWhitespace(quote.senderName)
    const preview = collapseWhitespace(quote.preview)
    return sender && preview ? `[引用 ${sender} 的消息]: "${preview}"` : []
  }).join('\n')
}
