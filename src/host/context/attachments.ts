import type { PublicAttachment } from '../../shared/types.ts'
import { CeteError } from '../errors.ts'
import { type CeteStore, toPublicAttachment } from '../store.ts'

const MAX_INLINE_TEXT_ATTACHMENT_CHARS = 24_000

/**
 * Format text & binary attachment context for a prompt so both Chat and Agent modes can read attached files.
 */
export function buildAttachmentContext(
  store: Pick<CeteStore, 'readAttachmentBytes' | 'getAttachment'>,
  attachments: PublicAttachment[],
): string {
  if (attachments.length === 0) return ''
  const parts: string[] = []
  for (const att of attachments) {
    if (att.isText) {
      try {
        const { buffer } = store.readAttachmentBytes(att.id)
        const raw = buffer.toString('utf8')
        const clipped = raw.length > MAX_INLINE_TEXT_ATTACHMENT_CHARS
          ? `${raw.slice(0, MAX_INLINE_TEXT_ATTACHMENT_CHARS)}\n...(truncated ${raw.length - MAX_INLINE_TEXT_ATTACHMENT_CHARS} chars)`
          : raw
        parts.push(`[Attachment: ${att.fileName} (${att.mime}, ${att.size} bytes)]\n\`\`\`\n${clipped}\n\`\`\``)
      } catch {
        parts.push(`[Attachment: ${att.fileName} (${att.mime}, ${att.size} bytes, unreadable)]`)
      }
    } else {
      const found = store.getAttachment(att.id)
      const pathHint = found ? `, local path: ${found.filePath}` : ''
      parts.push(`[Attachment: ${att.fileName} (${att.mime}, ${att.size} bytes${pathHint})]`)
    }
  }
  return parts.join('\n\n')
}

export function resolveAttachments(
  store: Pick<CeteStore, 'getAttachment' | 'saveAttachmentFromLocalFile'>,
  attachmentIds?: string[],
  files?: string[],
  maxAttachmentMb = 25,
): PublicAttachment[] {
  const out: PublicAttachment[] = []
  const seen = new Set<string>()
  const maxBytes = maxAttachmentMb * 1024 * 1024

  if (Array.isArray(attachmentIds)) {
    for (const id of attachmentIds) {
      const clean = String(id || '').trim()
      if (!clean || seen.has(clean)) continue
      const found = store.getAttachment(clean)
      if (!found) {
        throw new CeteError(`Attachment "${clean}" not found.`, 'CETE_ATTACHMENT_ERROR')
      }
      seen.add(clean)
      out.push(toPublicAttachment(found.record))
    }
  }

  if (Array.isArray(files)) {
    for (const fp of files) {
      const clean = String(fp || '').trim()
      if (!clean) continue
      const saved = store.saveAttachmentFromLocalFile(clean, maxBytes)
      if (!seen.has(saved.id)) {
        seen.add(saved.id)
        out.push(toPublicAttachment(saved))
      }
    }
  }
  return out
}
