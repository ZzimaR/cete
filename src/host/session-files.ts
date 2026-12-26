import { rmSync } from 'node:fs'
import { join } from 'node:path'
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

export function openHistory(dir: string, key: string): SessionHistory {
  const files = historyFiles(dir, key)
  return new SessionHistory({
    revision: () => fileRevision(files.messages),
    readMessages: () => readJsonFile<MessageRecord[]>(files.messages, []),
    writeMessages: messages => atomicWriteJson(files.messages, messages, true),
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
  rmSync(files.compaction, { force: true })
  try { rmSync(files.messages, { force: true }) } catch {}
}
