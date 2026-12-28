import type { Context } from '@deepseek-ai/cordis'
import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import type { PublicAttachment } from '../../shared/types.ts'
import { safeGetService } from '../services.ts'
import type { CeteStore } from '../store.ts'

type DshImageMediaType = 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif'
const DSH_IMAGE_MEDIA_TYPES = new Set<string>(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])

interface DshImageRef {
  attachmentId: string
  mediaType: DshImageMediaType
  bytes: number
  width: number
  height: number
  name?: string
}

interface DshAttachmentService {
  saveImage?: (input: { data: Uint8Array; mediaType: DshImageMediaType; name?: string }) => Promise<DshImageRef>
}

export class DshTurnImages {
  private readonly admittedImageRefs = new Map<string, DshImageRef>()

  constructor(
    private readonly ctx: Context,
    private readonly store: Pick<CeteStore, 'readAttachmentBytes'>,
  ) {}

  async resolve(attachments?: PublicAttachment[]): Promise<ContentBlock[]> {
    if (!attachments || attachments.length === 0) return []
    const svc = safeGetService<DshAttachmentService>(this.ctx, 'attachments')
    if (!svc || typeof svc.saveImage !== 'function') return []
    const blocks: ContentBlock[] = []
    for (const att of attachments) {
      if (!att.isImage || !DSH_IMAGE_MEDIA_TYPES.has(att.mime)) continue
      try {
        let ref = this.admittedImageRefs.get(att.id)
        if (!ref) {
          const { buffer } = this.store.readAttachmentBytes(att.id)
          ref = await svc.saveImage({
            data: new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength),
            mediaType: att.mime as DshImageMediaType,
            name: att.fileName,
          })
          this.admittedImageRefs.set(att.id, ref)
        }
        blocks.push({ type: 'image', attachment: ref } as unknown as ContentBlock)
      } catch {
        // Degrade gracefully to the inline text attachment hint when an image cannot be admitted
      }
    }
    return blocks
  }
}
