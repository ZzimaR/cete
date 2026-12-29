import { copyFileSync, mkdirSync, readdirSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import type { DamagedFile } from '@cete/contracts/types.ts'
import { atomicWriteJson, fileRevision, readJsonFile } from '../persistence.ts'

const folder = (dataDir: string) => join(dataDir, 'damaged')
const name = /^(\d{13})-(memory|skills|sessions|projects)\.\w+$/

function keepAs(dataDir: string, kind: DamagedFile['kind'], extension: string) {
  mkdirSync(folder(dataDir), { recursive: true })
  return join(folder(dataDir), `${Date.now()}-${kind}.${extension}`)
}

/** Files that could not be read and were replaced. Nothing in here is ever deleted automatically. */
export function damagedFiles(dataDir: string): DamagedFile[] {
  let entries: string[]
  try { entries = readdirSync(folder(dataDir)) } catch { return [] }
  return entries.flatMap(entry => {
    const match = name.exec(entry)
    return match ? [{ id: entry, kind: match[2] as DamagedFile['kind'], atMs: Number(match[1]) }] : []
  }).sort((a, b) => b.atMs - a.atMs)
}

/**
 * Read a JSON file. Content that is not JSON at all is copied aside and replaced, so one bad file
 * cannot stop everything else. Access errors and unknown versions still throw.
 */
export function readRepairable<T>(dataDir: string, kind: DamagedFile['kind'], path: string, missing: T, rebuild: () => T): T {
  const revision = fileRevision(path)
  try {
    return readJsonFile(path, missing)
  } catch (error) {
    if (!((error as Error).cause instanceof SyntaxError)) throw error
    const value = rebuild()
    // Another host may have repaired it in the meantime.
    if (fileRevision(path) !== revision) return readJsonFile(path, missing)
    copyFileSync(path, keepAs(dataDir, kind, 'json'))
    atomicWriteJson(path, value)
    return value
  }
}

export function isDamagedDatabase(error: unknown) {
  // The low byte holds the primary code: SQLITE_CORRUPT or SQLITE_NOTADB.
  const code = Number((error as { errcode?: number } | null)?.errcode) & 0xff
  return code === 11 || code === 26
}

/** Move a closed database away together with its journals. Returns false when another host already replaced it. */
export function setDatabaseAside(dataDir: string, kind: DamagedFile['kind'], path: string, revision: string | undefined) {
  if (fileRevision(path) !== revision) return false
  const kept = keepAs(dataDir, kind, 'sqlite')
  renameSync(path, kept)
  for (const suffix of ['-wal', '-shm', '-journal']) {
    try { renameSync(path + suffix, kept + suffix) } catch { /* Usually there is none. */ }
  }
  return true
}
