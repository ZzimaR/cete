import type { DatabaseSync } from 'node:sqlite'
import { installCoordinationSchema } from './coordination-schema.ts'
import { installTaskDeliverySchema } from './delivery.ts'

/** Create the task and inbox tables, then add the columns that older files lack. */
export function installTaskSchema(db: DatabaseSync) {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS collab_tasks (
      id TEXT PRIMARY KEY,
      parent_task_id TEXT,
      chain_id TEXT,
      conversation_id TEXT NOT NULL,
      conversation_name TEXT,
      requester_id TEXT NOT NULL,
      requester_name TEXT NOT NULL,
      owner_id TEXT NOT NULL,
      owner_name TEXT NOT NULL,
      objective TEXT NOT NULL,
      mode TEXT NOT NULL DEFAULT 'async',
      status TEXT NOT NULL DEFAULT 'pending',
      depends_on_json TEXT,
      notify_bot_id TEXT,
      notify_bot_name TEXT,
      hop_count INTEGER NOT NULL DEFAULT 0,
      timeout_sec INTEGER,
      termination_reason TEXT,
      runner_id TEXT,
      lease_expires_at_ms INTEGER,
      result TEXT,
      error TEXT,
      created_at_ms INTEGER NOT NULL,
      started_at_ms INTEGER,
      completed_at_ms INTEGER,
      updated_at_ms INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_collab_tasks_status ON collab_tasks(status, updated_at_ms DESC);
    CREATE INDEX IF NOT EXISTS idx_collab_tasks_conv ON collab_tasks(conversation_id, created_at_ms DESC);
    CREATE INDEX IF NOT EXISTS idx_collab_tasks_owner ON collab_tasks(owner_id, created_at_ms DESC);
    CREATE INDEX IF NOT EXISTS idx_collab_tasks_parent ON collab_tasks(parent_task_id);

    CREATE TABLE IF NOT EXISTS accepted_artifacts (
      task_id TEXT PRIMARY KEY,
      payload TEXT NOT NULL
    );
    CREATE TRIGGER IF NOT EXISTS remove_task_artifacts AFTER DELETE ON collab_tasks
    BEGIN
      DELETE FROM accepted_artifacts WHERE task_id = OLD.id;
    END;

    CREATE TABLE IF NOT EXISTS pending_task_notices (
      task_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      payload TEXT NOT NULL,
      PRIMARY KEY (task_id, kind)
    );

    CREATE TABLE IF NOT EXISTS inbox_items (
      id TEXT PRIMARY KEY,
      recipient_id TEXT NOT NULL DEFAULT 'user',
      from_bot_id TEXT,
      from_bot_name TEXT,
      conversation_id TEXT,
      conversation_name TEXT,
      task_id TEXT,
      kind TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      body_notice_json TEXT,
      read INTEGER NOT NULL DEFAULT 0,
      created_at_ms INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_inbox_recipient_read ON inbox_items(recipient_id, read, created_at_ms DESC);
    CREATE INDEX IF NOT EXISTS idx_inbox_task ON inbox_items(task_id);
  `)
  // Serialize schema inspection and migration across hosts.
  db.exec('BEGIN IMMEDIATE')
  try {
    const cols = new Set(
      (db.prepare('PRAGMA table_info(collab_tasks)').all() as Array<{ name: string }>).map(c => c.name),
    )
    const inboxCols = new Set(db.prepare('PRAGMA table_info(inbox_items)').all().map(col => col.name))
    if (!inboxCols.has('session_id')) {
      db.exec('ALTER TABLE inbox_items ADD COLUMN session_id TEXT')
    }
    if (!inboxCols.has('body_notice_json')) {
      db.exec('ALTER TABLE inbox_items ADD COLUMN body_notice_json TEXT')
    }
    const migrations: Array<[string, string]> = [
      ['task_kind', "ALTER TABLE collab_tasks ADD COLUMN task_kind TEXT NOT NULL DEFAULT 'work'"],
      ['studio_phase', 'ALTER TABLE collab_tasks ADD COLUMN studio_phase TEXT'],
      ['attempt', 'ALTER TABLE collab_tasks ADD COLUMN attempt INTEGER NOT NULL DEFAULT 0'],
      ['no_shell', 'ALTER TABLE collab_tasks ADD COLUMN no_shell INTEGER NOT NULL DEFAULT 0'],
      ['needs_decision', 'ALTER TABLE collab_tasks ADD COLUMN needs_decision TEXT'],
      ['decision_question', 'ALTER TABLE collab_tasks ADD COLUMN decision_question TEXT'],
      ['decision_for_json', 'ALTER TABLE collab_tasks ADD COLUMN decision_for_json TEXT'],
      ['session_id', 'ALTER TABLE collab_tasks ADD COLUMN session_id TEXT'],
      ['request_message_id', 'ALTER TABLE collab_tasks ADD COLUMN request_message_id TEXT'],
      ['acceptance_json', 'ALTER TABLE collab_tasks ADD COLUMN acceptance_json TEXT'],
      ['verifier_id', 'ALTER TABLE collab_tasks ADD COLUMN verifier_id TEXT'],
      ['inspect_only', 'ALTER TABLE collab_tasks ADD COLUMN inspect_only INTEGER NOT NULL DEFAULT 0'],
      ['pause_reason', 'ALTER TABLE collab_tasks ADD COLUMN pause_reason TEXT'],
      ['review_phase', 'ALTER TABLE collab_tasks ADD COLUMN review_phase TEXT'],
      ['review_at_ms', 'ALTER TABLE collab_tasks ADD COLUMN review_at_ms INTEGER'],
      ['submission_json', 'ALTER TABLE collab_tasks ADD COLUMN submission_json TEXT'],
      ['decision_refs_json', 'ALTER TABLE collab_tasks ADD COLUMN decision_refs_json TEXT'],
      ['question_json', 'ALTER TABLE collab_tasks ADD COLUMN question_json TEXT'],
      ['answers_json', 'ALTER TABLE collab_tasks ADD COLUMN answers_json TEXT'],
      ['checkpoint', 'ALTER TABLE collab_tasks ADD COLUMN checkpoint TEXT'],
      ['guidance', "ALTER TABLE collab_tasks ADD COLUMN guidance TEXT NOT NULL DEFAULT ''"],
      ['post_result', 'ALTER TABLE collab_tasks ADD COLUMN post_result INTEGER NOT NULL DEFAULT 1'],
      ['chain_id', 'ALTER TABLE collab_tasks ADD COLUMN chain_id TEXT'],
      ['depends_on_json', 'ALTER TABLE collab_tasks ADD COLUMN depends_on_json TEXT'],
      ['notify_bot_id', 'ALTER TABLE collab_tasks ADD COLUMN notify_bot_id TEXT'],
      ['notify_bot_name', 'ALTER TABLE collab_tasks ADD COLUMN notify_bot_name TEXT'],
      ['hop_count', 'ALTER TABLE collab_tasks ADD COLUMN hop_count INTEGER NOT NULL DEFAULT 0'],
      ['timeout_sec', 'ALTER TABLE collab_tasks ADD COLUMN timeout_sec INTEGER'],
      ['termination_reason', 'ALTER TABLE collab_tasks ADD COLUMN termination_reason TEXT'],
      ['runner_id', 'ALTER TABLE collab_tasks ADD COLUMN runner_id TEXT'],
      ['lease_expires_at_ms', 'ALTER TABLE collab_tasks ADD COLUMN lease_expires_at_ms INTEGER'],
    ]
    for (const [col, sql] of migrations) {
      if (!cols.has(col)) db.exec(sql)
    }
    db.exec('CREATE INDEX IF NOT EXISTS idx_collab_tasks_chain ON collab_tasks(chain_id, created_at_ms ASC)')
    installCoordinationSchema(db, !cols.has('task_kind'))
    installTaskDeliverySchema(db)
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}
