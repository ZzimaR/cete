import type { DatabaseSync } from 'node:sqlite'

/** Connection settings. SQLite refuses them inside a transaction. */
export function configureMemoryDatabase(db: DatabaseSync) {
  db.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA temp_store = MEMORY')
}

/** Core tables shared by the runtime and offline profile restore. Run it inside a transaction, so it reaches the disk once. */
export function installMemorySchema(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS memories (
      id TEXT PRIMARY KEY,
      scope TEXT NOT NULL,
      scope_id TEXT,
      type TEXT NOT NULL DEFAULT 'fact',
      content TEXT NOT NULL,
      tags_json TEXT,
      source_message_id TEXT,
      source_conversation_id TEXT,
      importance INTEGER NOT NULL DEFAULT 3,
      pinned INTEGER NOT NULL DEFAULT 0,
      dm_only INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active',
      suggested_action TEXT,
      target_memory_id TEXT,
      previous_content TEXT,
      suggested_pinned INTEGER,
      created_at_ms INTEGER NOT NULL,
      updated_at_ms INTEGER NOT NULL,
      last_used_at_ms INTEGER,
      expires_at_ms INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_memories_scope_status ON memories(scope, scope_id, status);
    CREATE INDEX IF NOT EXISTS idx_memories_updated ON memories(updated_at_ms DESC);
    CREATE VIRTUAL TABLE IF NOT EXISTS memories_fts USING fts5(
      id UNINDEXED,
      content,
      tags,
      tokenize = 'trigram'
    );
  `)
}

/** Add the columns that older memory.sqlite files lack. */
export function upgradeMemorySchema(db: DatabaseSync) {
  const cols = new Set(
    (db.prepare('PRAGMA table_info(memories)').all() as Array<{ name: string }>).map(c => c.name),
  )
  if (!cols.has('source_session_id')) db.exec('ALTER TABLE memories ADD COLUMN source_session_id TEXT')
  if (!cols.has('lesson_kind')) db.exec('ALTER TABLE memories ADD COLUMN lesson_kind TEXT')
  if (!cols.has('lesson_task_id')) db.exec('ALTER TABLE memories ADD COLUMN lesson_task_id TEXT')
  db.exec('CREATE INDEX IF NOT EXISTS idx_memory_lessons ON memories(lesson_task_id) WHERE lesson_task_id IS NOT NULL')
  if (!cols.has('suggested_action')) db.exec('ALTER TABLE memories ADD COLUMN suggested_action TEXT')
  if (!cols.has('target_memory_id')) db.exec('ALTER TABLE memories ADD COLUMN target_memory_id TEXT')
  if (!cols.has('previous_content')) db.exec('ALTER TABLE memories ADD COLUMN previous_content TEXT')
  if (!cols.has('suggested_pinned')) db.exec('ALTER TABLE memories ADD COLUMN suggested_pinned INTEGER')
  db.exec("CREATE INDEX IF NOT EXISTS idx_memories_target_pending ON memories(target_memory_id) WHERE status = 'pending'")
  if (!cols.has('idle_days')) db.exec('ALTER TABLE memories ADD COLUMN idle_days INTEGER')
  // Rows from before projects keep NULL, so they still count everywhere in their scope.
  if (!cols.has('project_id')) db.exec('ALTER TABLE memories ADD COLUMN project_id TEXT')
}
