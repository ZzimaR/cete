import type { PublicAttachment } from '@cete/contracts/types.ts'
import { safeGetService, type Context } from '../services.ts'
import type { CeteStore } from '../store.ts'
import type { ContentBlock, ImageAttachment, ImageMediaType } from './protocol.ts'

const IMAGE_MEDIA_TYPES = new Set<string>(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])

interface AttachmentService {
  saveImage?: (input: { data: Uint8Array; mediaType: ImageMediaType; name?: string }) => ImageAttachment | Promise<ImageAttachment>
}

export class TurnImages {
  private readonly admittedImageRefs = new Map<string, ImageAttachment>()

  constructor(
    private readonly ctx: Context,
    private readonly store: Pick<CeteStore, 'readAttachmentBytes'>,
  ) {}

  async resolve(attachments?: PublicAttachment[]): Promise<ContentBlock[]> {
    if (!attachments || attachments.length === 0) return []
    const svc = safeGetService<AttachmentService>(this.ctx, 'attachments')
    if (!svc || typeof svc.saveImage !== 'function') return []
    const blocks: ContentBlock[] = []
    for (const att of attachments) {
      if (!att.isImage || !IMAGE_MEDIA_TYPES.has(att.mime)) continue
      try {
        let ref = this.admittedImageRefs.get(att.id)
        if (!ref) {
          const { buffer } = this.store.readAttachmentBytes(att.id)
          ref = await svc.saveImage({
            data: new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength),
            mediaType: att.mime as ImageMediaType,
            name: att.fileName,
          })
          this.admittedImageRefs.set(att.id, ref)
        }
        blocks.push({ type: 'image', attachment: ref })
      } catch {
        // Degrade gracefully to the inline text attachment hint when an image cannot be admitted
      }
    }
    return blocks
  }
}
