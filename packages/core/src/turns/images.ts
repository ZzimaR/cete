import type { PublicAttachment } from '@cete/contracts/types.ts'
import type { CeteStore } from '../store.ts'
import type { ContentBlock } from './protocol.ts'

const mediaTypes = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])

/** Pictures the user attached, as the model reads them. */
export class TurnImages {
  private readonly store: Pick<CeteStore, 'readAttachmentBytes'>

  constructor(store: Pick<CeteStore, 'readAttachmentBytes'>) {
    this.store = store
  }

  read(attachments: readonly PublicAttachment[] = []): ContentBlock[] {
    return attachments.flatMap((item): ContentBlock[] => {
      if (!item.isImage || !mediaTypes.has(item.mime)) return []
      try {
        const { buffer } = this.store.readAttachmentBytes(item.id)
        return [{ type: 'image', attachment: { url: `data:${item.mime};base64,${buffer.toString('base64')}` } }]
      } catch {
        // The message still names the attachment when its file is gone.
        return []
      }
    })
  }
}
