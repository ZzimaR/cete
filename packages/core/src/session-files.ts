import { createHash } from 'node:crypto'
import { lstatSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { legacySessionId, SessionCatalog, type SessionCatalogData, type SessionProject } from '@cete/contracts/sessions/catalog.ts'
import { SessionHistory, type HistorySummary } from './sessions/history.ts'
import { historyStorage } from './sessions/database.ts'
import type { CompactionSummary } from '@cete/contracts/types.ts'
import { CeteError } from './errors.ts'
import { atomicWriteJson, readJsonFile } from './persistence.ts'
import { readRepairable } from './storage/damaged.ts'

/** Preserve both filename conventions used by existing Cete installations. */
function historyFiles(dir: string, key: string) {
  const name = key.replace(/[^A-Za-z0-9._-]/g, '_') + '.json'
  return {
    messages: join(dir, name),
    summary: join(dir, '.summary', name),
    compaction: join(dir, key.replace(/[^A-Za-z0-9_-]/g, '_') + '.compaction.json'),
  }
}

export function openHistory(dir: string, key: string, cursorScope?: string, versions = () => dir): SessionHistory {
  const files = historyFiles(dir, key)
  rejectLinks([dir, join(dir, '.summary'), ...Object.values(files)])
  const storage = historyStorage(files.messages, cursorScope ?? key)
  return new SessionHistory({
    cursorScope,
    ...storage,
    writeMessages(records) {
      const revision = storage.writeMessages(records)
      // Copies from before the move to SQLite would keep what the user just removed.
      for (const copy of [files.messages, files.messages + '.pre-sqlite', files.summary]) {
        try { rmSync(copy, { force: true }) } catch { /* The change has already committed. */ }
      }
      return revision
    },
    discardVersions(messages) {
      for (const msg of messages) for (const entry of msg.changes ?? []) {
        if (!/^[a-f0-9-]{36}$/.test(entry.id)) continue
        try { rmSync(join(versions(), 'change-' + entry.id + '.json'), { force: true }) }
        catch { /* The history mutation has already committed. */ }
      }
    },
    readSummary: () => readJsonFile<HistorySummary | null>(files.summary, null),
    writeSummary: summary => atomicWriteJson(files.summary, summary),
    readCompaction: () => readJsonFile<CompactionSummary | null>(files.compaction, null),
    writeCompaction: record => atomicWriteJson(files.compaction, record),
    clearCompaction: () => rmSync(files.compaction, { force: true }),
    error: (message, code) => new CeteError(message, code),
  })
}

export function removeHistory(dir: string, key: string): void {
  const files = historyFiles(dir, key)
  try { rmSync(files.summary, { force: true }) } catch {}
  try { rmSync(files.compaction, { force: true }) } catch {}
  const path = files.messages.slice(0, -5) + '.sqlite'
  for (const entry of [files.messages, files.messages + '.pre-sqlite', path, path + '-journal', path + '-wal', path + '-shm']) {
    try { rmSync(entry, { force: true }) } catch {}
  }
}

export function rejectLinks(paths: string[]): void {
  for (const path of paths) {
    if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) {
      throw new CeteError('Session storage cannot use symbolic links.', 'CETE_RUN_FAILED')
    }
  }
}

/** Keep external ids out of storage paths, including paths used for target cleanup. */
export function sessionDirectory(dataDir: string, targetId: string): string {
  const root = join(dataDir, 'sessions')
  const dir = join(root, createHash('sha256').update(targetId).digest('hex'))
  rejectLinks([root, dir, join(dir, '.summary')])
  return dir
}

/**
 * List the conversations found on disk after their index was damaged. Titles come from the first
 * message. Lost project folders and permissions fall back to the safest choice.
 */
function rebuildCatalog(dir: string, target: { id: string; createdAtMs: number }): SessionCatalogData {
  const { id: targetId, createdAtMs } = target
  const ids = new Set(readdirSync(dir).flatMap(entry => /^([0-9a-f-]{36})\.(?:json|sqlite)$/.exec(entry)?.[1] ?? []))
  const found = [...ids].map(id => {
    let first: { text: string; atMs: number } | undefined
    let last = 0
    try {
      const messages = openHistory(dir, id).readAllMessages()
      const opening = messages.find(message => message.role === 'user') ?? messages[0]
      if (opening) first = { text: opening.text, atMs: messages[0]!.timestampMs }
      last = messages.at(-1)?.timestampMs ?? 0
    } catch { /* The conversation stays listed and reports its own error when opened. */ }
    const created = Math.max(0, Math.trunc(first?.atMs || createdAtMs))
    const title = Array.from(first?.text.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim() ?? '').slice(0, 40).join('').trim()
    return {
      id, targetId, legacy: false, title: title || new Date(created).toISOString(), permission: 'read-only' as const,
      createdAtMs: created, updatedAtMs: Math.max(created, Math.trunc(last)),
    }
  }).sort((a, b) => a.createdAtMs - b.createdAtMs)
  return {
    version: 1, targetId,
    sessions: [{ id: legacySessionId(targetId), targetId, legacy: true, title: '', createdAtMs, updatedAtMs: createdAtMs }, ...found],
  }
}

export function openCatalog(dataDir: string, target: { id: string; createdAtMs: number },
  resolveProject?: (project: SessionProject) => SessionProject): SessionCatalog {
  const dir = sessionDirectory(dataDir, target.id)
  const file = join(dir, 'index.json')
  rejectLinks([file])
  return new SessionCatalog({
    targetId: target.id,
    createdAtMs: target.createdAtMs ?? 0,
    resolveProject,
    read: () => readRepairable<unknown>(dataDir, 'sessions', file, undefined,
      () => rebuildCatalog(dir, { id: target.id, createdAtMs: target.createdAtMs ?? 0 })),
    write: data => atomicWriteJson(file, data),
    error: (message, code) => new CeteError(message, code),
  })
}
