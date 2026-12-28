import { createHash } from 'node:crypto'
import { lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isPhoto } from '@cete/contracts/avatars.ts'

/** The editor sends a 256 pixel square, which stays far below this. */
export const MAX_PHOTO_BYTES = 512 * 1024

/** Trust the bytes, never a declared type. Formats that can carry scripts are not accepted. */
export function photoType(bytes: Buffer): string | undefined {
  if (bytes.length < 16) return
  if (bytes.readUInt32BE(0) === 0x89504e47) return 'image/png'
  if (bytes.readUIntBE(0, 3) === 0xffd8ff) return 'image/jpeg'
  if (bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP') return 'image/webp'
}

/**
 * Photos uploaded for agents and rooms. The id comes from the content and is stored like any
 * other avatar preset, so messages, tasks and exports need no extra field.
 */
export class AvatarPhotos {
  private readonly dir: string
  constructor(dataDir: string) { this.dir = join(dataDir, 'avatars') }

  save(bytes: Buffer): string | undefined {
    if (bytes.length > MAX_PHOTO_BYTES || !photoType(bytes)) return
    const id = 'photo-' + createHash('sha256').update(bytes).digest('hex').slice(0, 24)
    if (this.read(id)) return id
    mkdirSync(this.dir, { recursive: true })
    const temp = join(this.dir, `${id}.${process.pid}.tmp`)
    writeFileSync(temp, bytes, { mode: 0o600 })
    renameSync(temp, join(this.dir, id))
    return id
  }

  read(id: string): { bytes: Buffer; type: string } | undefined {
    if (!isPhoto(id)) return
    const path = join(this.dir, id)
    const stat = lstatSync(path, { throwIfNoEntry: false })
    if (!stat?.isFile() || stat.size > MAX_PHOTO_BYTES) return
    const bytes = readFileSync(path)
    const type = photoType(bytes)
    return type ? { bytes, type } : undefined
  }

  /** Remove photos that no agent or room uses any more. Call while holding the store lock. */
  prune(used: ReadonlySet<string | undefined>) {
    try {
      for (const name of readdirSync(this.dir)) if (isPhoto(name) && !used.has(name)) rmSync(join(this.dir, name), { force: true })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') console.warn('[cete] could not remove unused avatar photos')
    }
  }
}
