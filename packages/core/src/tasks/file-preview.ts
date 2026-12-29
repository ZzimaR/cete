import { lstat, realpath } from 'node:fs/promises'
import type { TaskAcceptance } from '@cete/contracts/types.ts'
import { redactSecrets } from '@cete/contracts/secret-patterns.ts'
import { imageName, isPreviewPath } from '@cete/contracts/workspacePreview.ts'
import { fingerprint, parseChecks } from './delivery-audit.ts'

// Only expose text from the exact file version the host verified.
export async function previewDelivery(cwd: string, acceptance: TaskAcceptance, file: string) {
  const last = acceptance.reviews?.at(-1)
  if (last?.outcome !== 'accepted' || !last.proofs?.length || !acceptance.checks?.files.includes(file) ||
    parseChecks('交付文件：' + file)?.files[0] !== file) return
  try {
    const root = await realpath(cwd)
    if (acceptance.workspace !== root) return
    return readPreview(root, file, last.proofs)
  } catch {
    return
  }
}

export async function previewWorkspaceFile(cwd: string, file: string) {
  if (!isPreviewPath(file)) return
  try {
    // Use the same native path representation as fingerprint, including Windows short paths.
    const dir = await lstat(cwd)
    if (!dir.isDirectory() || dir.isSymbolicLink()) return
    const root = await realpath(cwd)
    const resolved = await lstat(root)
    if (dir.dev !== resolved.dev || dir.ino !== resolved.ino) return
    return readPreview(root, file)
  } catch {
    return
  }
}

async function readPreview(root: string, file: string, proofs?: string[]) {
  try {
    const chunks: Buffer[] = []
    const image = imageName.test(file)
    const proof = await fingerprint(root, file, { left: image ? 4 * 1024 * 1024 : 256 * 1024, buffer: Buffer.alloc(16384) },
      undefined, chunk => chunks.push(Buffer.from(chunk)))
    if (proofs && !proofs.includes(proof)) return
    const bytes = Buffer.concat(chunks)
    if (image) {
      const mime = bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' ? 'png'
        : bytes.subarray(0, 3).toString('hex') === 'ffd8ff' ? 'jpeg'
        : /^GIF8[79]a$/.test(bytes.toString('ascii', 0, 6)) ? 'gif'
        : bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP' ? 'webp' : ''
      return mime ? 'data:image/' + mime + ';base64,' + bytes.toString('base64') : undefined
    }
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    if (!text.includes('\0')) return redactSecrets(text)
  } catch {
    // A removed, oversized, linked or unreadable file is unavailable.
  }
}
