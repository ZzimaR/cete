import { join } from 'node:path'
import { CeteError } from './errors.ts'

/** Hold an OS-backed SQLite write lock until the coordinator and its workers stop. */
export function acquireProjectOwner(dataDir: string): () => void {
  const sqlite = process.getBuiltinModule?.('node:sqlite') as typeof import('node:sqlite') | undefined
  if (!sqlite) {
    throw new CeteError('Project execution requires SQLite in the DSH Node.js runtime.', 'CETE_AGENT_UNAVAILABLE')
  }

  const db = new sqlite.DatabaseSync(join(dataDir, 'project-owner.sqlite'))
  try {
    db.exec('PRAGMA busy_timeout=0; BEGIN IMMEDIATE')
  } catch (error) {
    db.close()
    const code = (error as { errcode?: number }).errcode
    if (code === 5 || code === 6) {
      throw new CeteError('Another DSH process is managing projects in this Cete data directory.', 'CETE_RUN_ACTIVE')
    }
    throw error
  }

  return () => db.close()
}
