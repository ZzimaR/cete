import { createHash } from 'node:crypto'
import { lstatSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { SessionCatalog } from '../shared/sessions/catalog.ts'
import { SessionHistory, type HistorySummary } from '../shared/sessions/history.ts'
import type { CompactionSummary, MessageRecord } from '../shared/types.ts'
import { CeteError } from './errors.ts'
import { atomicWriteJson, fileRevision, readJsonFile } from './persistence.ts'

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
  if (cursorScope) rejectLinks(Object.values(files))
  return new SessionHistory({
    cursorScope,
    revision: () => fileRevision(files.messages),
    readMessages: () => readJsonFile<MessageRecord[]>(files.messages, []),
    writeMessages: messages => atomicWriteJson(files.messages, messages, true),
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
  try { rmSync(files.messages, { force: true }) } catch {}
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

export function openCatalog(dataDir: string, target: { id: string; createdAtMs: number }): SessionCatalog {
  const file = join(sessionDirectory(dataDir, target.id), 'index.json')
  rejectLinks([file])
  return new SessionCatalog({
    targetId: target.id,
    createdAtMs: target.createdAtMs ?? 0,
    read: () => readJsonFile<unknown>(file, undefined),
    write: data => atomicWriteJson(file, data),
    error: (message, code) => new CeteError(message, code),
  })
}
