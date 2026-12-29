import { lstatSync } from 'node:fs'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import type { BotKind, MemoryType, ScheduledTask } from '@cete/contracts/types.ts'
import { configureMemoryDatabase, installMemorySchema, upgradeMemorySchema } from '@cete/core/memory/schema.ts'
import { redactSecrets } from '@cete/contracts/secret-patterns.ts'

export interface Note {
  id: string
  scope: 'user' | BotKind
  scope_id: string | null
  type: MemoryType
  content: string
  importance: number
  pinned: number
  dm_only: number
  created_at_ms: number
  updated_at_ms: number
  expires_at_ms: number | null
  /** The backup leaves projects out. The id only tells the owner that this note did not apply everywhere. */
  project_id?: string | null
}

export function sanitizeMemory(note: Note, targets: Map<string, BotKind>): Note {
  const { id, scope, scope_id, type, content, importance, pinned, dm_only, created_at_ms, updated_at_ms, expires_at_ms, project_id = null } = note
  if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(id) || redactSecrets(id) !== id ||
      !(scope === 'user' ? scope_id === null : scope_id && targets.get(scope_id) === scope) ||
      !['fact', 'decision', 'preference', 'summary', 'constraint'].includes(type) || typeof content !== 'string' ||
      ![0, 1].includes(dm_only) || ![0, 1].includes(pinned) || ![1, 2, 3, 4, 5].includes(importance) ||
      !Number.isSafeInteger(created_at_ms) || !Number.isSafeInteger(updated_at_ms) ||
      !(expires_at_ms === null || Number.isSafeInteger(expires_at_ms)) ||
      !(project_id === null || typeof project_id === 'string' && /^[a-f0-9-]{36}$/.test(project_id))) throw Error('Invalid memory')
  return { id, scope, scope_id, type, content: redactSecrets(content), importance, pinned, dm_only, created_at_ms, updated_at_ms, expires_at_ms,
    ...(project_id && { project_id }) }
}

function database(dir: string, name: string, readOnly: boolean, run: (db: DatabaseSync) => void) {
  const path = join(dir, name + '.sqlite')
  if (readOnly) {
    const stat = lstatSync(path, { throwIfNoEntry: false })
    if (!stat) return
    for (const suffix of ['', '-wal', '-shm', '-journal']) {
      const file = lstatSync(path + suffix, { throwIfNoEntry: false })
      if (file && (!file.isFile() || file.nlink !== 1)) throw Error('Invalid database path')
    }
  }
  const sqlite = process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite')
  const db = new sqlite.DatabaseSync(path, { readOnly })
  try {
    db.exec('PRAGMA trusted_schema=OFF')
    if (readOnly) db.exec('BEGIN')
    run(db)
    if (readOnly) db.exec('COMMIT')
  } finally { db.close() }
}

// Select only ordinary notes. Lesson and publication rows would lose their
// audience restrictions and revocation links when detached from the source.
export function readTables(dir: string, targets: Set<string>) {
  const memories: Note[] = []
  const schedules: ScheduledTask[] = []
  database(dir, 'memory', true, db => {
    // A profile last opened by an older version has no projects yet.
    const project = db.prepare("SELECT 1 FROM pragma_table_info('memories') WHERE name='project_id'").get() ? ', project_id' : ''
    const notes = db.prepare('SELECT id, scope, scope_id, type, content, importance, pinned, dm_only, created_at_ms, updated_at_ms, expires_at_ms' + project +
      " FROM memories WHERE status='active' AND lesson_kind IS NULL AND id NOT IN (SELECT id FROM memory_publications) " +
      'AND (expires_at_ms IS NULL OR expires_at_ms>?)').all(Date.now()) as unknown as Note[]
    for (const note of notes) if (note.scope === 'user' || targets.has(note.scope_id!)) memories.push(note)
  })
  database(dir, 'schedules', true, db => {
    for (const row of db.prepare('SELECT data FROM scheduled_tasks').all()) {
      const task = JSON.parse(String(row.data)) as ScheduledTask
      if (targets.has(task.botId)) schedules.push(task)
    }
  })
  return { memories, schedules }
}

export function writeTables(dir: string, memories: Note[], schedules: ScheduledTask[]) {
  // A restored note is never recalled until the owner reviews it.
  if (memories.length) database(dir, 'memory', false, db => {
    configureMemoryDatabase(db)
    db.exec('BEGIN')
    installMemorySchema(db)
    upgradeMemorySchema(db)
    const insert = db.prepare('INSERT INTO memories (id, scope, scope_id, type, content, importance, pinned, dm_only, created_at_ms, updated_at_ms, expires_at_ms, project_id, status, suggested_action) ' +
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 'add')")
    for (const m of memories) insert.run(m.id, m.scope, m.scope_id, m.type, m.content, m.importance, m.pinned, m.dm_only, m.created_at_ms, m.updated_at_ms, m.expires_at_ms, m.project_id ?? null)
    db.exec('COMMIT')
  })
  if (schedules.length) database(dir, 'schedules', false, db => {
    db.exec('CREATE TABLE scheduled_tasks (id TEXT PRIMARY KEY, data TEXT NOT NULL); BEGIN')
    const insert = db.prepare('INSERT INTO scheduled_tasks (id, data) VALUES (?, ?)')
    for (const task of schedules) insert.run(task.id, JSON.stringify({ ...task, enabled: false }))
    db.exec('COMMIT')
  })
}
