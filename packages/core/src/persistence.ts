import type { DatabaseSync } from 'node:sqlite'
import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { CeteError } from './errors.ts'

/** Retry often. SQLite's own wait backs off to 100 ms, which misses the short gap between two writes of a busy host. */
function beginWrite(db: DatabaseSync, until: number) {
  db.exec('PRAGMA busy_timeout=20')
  for (;;) {
    try { return db.exec('BEGIN IMMEDIATE') }
    catch (error) {
      if (((error as { errcode?: number }).errcode ?? 0) % 256 !== 5 || Date.now() > until) throw error
    }
  }
}

/**
 * Serialize synchronous JSON read-modify-write operations across DSH hosts.
 * SQLite does not queue waiters, so a host first takes the turn, then waits for the lock as the only one in line.
 * A host that just wrote has to take a new turn. The system frees both locks when a host crashes.
 */
export function withStoreLock<T>(dir: string, write: () => T): T {
  const sqlite = process.getBuiltinModule?.('node:sqlite') as typeof import('node:sqlite') | undefined
  if (!sqlite) throw new CeteError('Writing Cete data requires SQLite in the DSH runtime.', 'CETE_AGENT_UNAVAILABLE')
  const until = Date.now() + 15_000
  const db = new sqlite.DatabaseSync(join(dir, 'store-lock.sqlite'))
  try {
    const turn = new sqlite.DatabaseSync(join(dir, 'store-turn.sqlite'))
    try {
      beginWrite(turn, until)
      beginWrite(db, until)
    } finally { turn.close() }
    return write()
  } finally {
    db.close()
  }
}

/** Keep the lock file stable so every host contends for the same SQLite transaction. */
export function tryClaimConversation(dir: string, botId: string) {
  return tryClaimExecution(dir, 'conversation', botId)
}

export function tryClaimExecution(dir: string, scope: 'agent' | 'conversation' | 'file' | 'workspace', identity: string): (() => void) | undefined {
  const sqlite = process.getBuiltinModule?.('node:sqlite') as typeof import('node:sqlite') | undefined
  if (!sqlite) throw new CeteError('Conversation claims require SQLite in the DSH runtime.', 'CETE_AGENT_UNAVAILABLE')
  const locksDir = join(dir, scope + '-locks')
  mkdirSync(locksDir, { recursive: true })
  const key = createHash('sha256').update(identity).digest('hex')
  const db = new sqlite.DatabaseSync(join(locksDir, `${key}.sqlite`))
  try {
    db.exec('PRAGMA busy_timeout=0; BEGIN IMMEDIATE')
    return () => db.close()
  } catch (error) {
    db.close()
    const code = (error as { errcode?: number }).errcode
    if (code === 5 || code === 6) return undefined
    throw error
  }
}

export function fileRevision(filePath: string): string | undefined {
  const stat = statSync(filePath, { throwIfNoEntry: false })
  return stat ? `${stat.ino}:${stat.mtimeMs}:${stat.size}` : undefined
}

export function atomicWriteJson(filePath: string, data: unknown, trackRevision = false): string | undefined {
  mkdirSync(resolve(filePath, '..'), { recursive: true })
  const tmpPath = `${filePath}.${randomUUID().slice(0, 8)}.tmp`
  writeFileSync(tmpPath, JSON.stringify(data, null, 2) + '\n', { encoding: 'utf8', flush: true, flag: 'wx', mode: 0o600 })
  const revision = trackRevision ? fileRevision(tmpPath) : undefined
  renameSync(tmpPath, filePath)
  return revision
}

export function readJsonFile<T>(filePath: string, fallback: T): T {
  try {
    const value = JSON.parse(readFileSync(filePath, 'utf8'))
    if (fallback !== null && typeof fallback === 'object' &&
        (!value || typeof value !== 'object' || Array.isArray(value) !== Array.isArray(fallback))) {
      throw new Error('Unexpected JSON structure')
    }
    return value
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return fallback
    throw new CeteError(`无法读取数据文件 ${filePath}，请检查权限或从备份恢复。`, 'CETE_RUN_FAILED', { cause: error })
  }
}
