import type { MessageQuote, QuotePreviewLabel, QuotedMessage } from './types.ts'

/** Long enough for a passage the user selected in a reply. */
const MAX_QUOTE_PREVIEW = 1000
const MAX_QUOTE_SENDER = 80
const MAX_QUOTE_ID = 128
/** Passages one message can quote. */
export const MAX_QUOTES = 5

function collapseWhitespace(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim()
}

export const quotePreviewLabels: Readonly<Record<QuotePreviewLabel['kind'], string>> = {
  code: '[Code snippet]', attachment: '[Attachment]',
}

export function buildQuotePreview(text: string, attachmentNames?: readonly string[]): Pick<MessageQuote, 'preview' | 'previewLabels'> {
  let preview = ''
  const previewLabels: QuotePreviewLabel[] = []
  const parts = text.split(/(```[\s\S]*?```)/g)
  for (const [index, part] of parts.entries()) {
    const code = index % 2 === 1
    const value = code ? quotePreviewLabels.code : collapseWhitespace(part.replace(/`([^`]+)`/g, '$1'))
    if (!value) continue
    if (preview) preview += ' '
    if (code) previewLabels.push({ kind: 'code', offset: preview.length })
    preview += value
    if (preview.length > 160) break
  }
  if (preview.length > 160) preview = `${preview.slice(0, 159).trimEnd()}…`
  if (preview) return { preview, previewLabels: previewLabels.filter(label =>
    preview.startsWith(quotePreviewLabels[label.kind], label.offset)) }
  if (attachmentNames?.length) return {
    preview: collapseWhitespace(`${quotePreviewLabels.attachment} ${attachmentNames.slice(0, 3).join(', ')}`),
    previewLabels: [{ kind: 'attachment', offset: 0 }],
  }
  return { preview: '', previewLabels }
}

/** Only recorded spans can be translated. Identical text elsewhere belongs to the author. */
export function formatQuotePreview(preview: string, labels: readonly QuotePreviewLabel[], translate: (key: string) => string): string {
  let start = 0
  let result = ''
  for (const { offset, kind } of labels) {
    const key = quotePreviewLabels[kind]
    if (offset < start || !preview.startsWith(key, offset)) continue
    result += preview.slice(start, offset) + translate(key)
    start = offset + key.length
  }
  return result + preview.slice(start)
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
  const previewLabels = Array.isArray(obj.previewLabels) ? obj.previewLabels.slice(0, MAX_QUOTE_PREVIEW).flatMap((label): QuotePreviewLabel[] => {
    if (!label || (label.kind !== 'code' && label.kind !== 'attachment') || !Number.isInteger(label.offset) || label.offset < 0) return []
    return preview.startsWith(quotePreviewLabels[label.kind as QuotePreviewLabel['kind']], label.offset)
      ? [{ kind: label.kind, offset: label.offset }] : []
  }) : undefined
  return {
    messageId,
    role,
    ...(senderId ? { senderId } : {}),
    senderName,
    preview,
    ...(previewLabels && { previewLabels }),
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
    return sender && preview ? `[Quoted message from ${sender}]: "${preview}"` : []
  }).join('\n')
}
