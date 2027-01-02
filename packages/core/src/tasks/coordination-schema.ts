import type { DatabaseSync } from 'node:sqlite'

// The chain is the stable run identity inside a session. Store its routing and
// wake-up here, but derive progress from tasks rather than keeping a second state machine.
export function installCoordinationSchema(db: DatabaseSync, upgrade: boolean) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS collab_runs (
      conversation_id TEXT NOT NULL, session_id TEXT NOT NULL, chain_id TEXT NOT NULL,
      request_message_id TEXT, lead_id TEXT, pending_task_id TEXT, cancelled INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (conversation_id, session_id, chain_id)
    );
    CREATE INDEX IF NOT EXISTS run_wake ON collab_runs(pending_task_id) WHERE pending_task_id IS NOT NULL;
    CREATE TABLE IF NOT EXISTS task_attempts (
      task_id TEXT NOT NULL, attempt INTEGER NOT NULL, actor_id TEXT NOT NULL,
      phase TEXT NOT NULL, started_at_ms INTEGER NOT NULL, ended_at_ms INTEGER, outcome TEXT,
      PRIMARY KEY (task_id,attempt)
    );
  `)
  if (upgrade) migrateChains(db)
  db.exec(`
    CREATE TRIGGER IF NOT EXISTS open_collab_run AFTER INSERT ON collab_tasks
    WHEN NEW.chain_id IS NOT NULL AND NEW.mode='async'
    BEGIN
      INSERT INTO collab_runs(conversation_id,session_id,chain_id,request_message_id,lead_id)
      VALUES(NEW.conversation_id,coalesce(NEW.session_id,''),NEW.chain_id,NEW.request_message_id,
        CASE WHEN NEW.parent_task_id IS NULL THEN NEW.notify_bot_id END)
      ON CONFLICT(conversation_id,session_id,chain_id) DO UPDATE SET
        request_message_id=coalesce(request_message_id,excluded.request_message_id),
        lead_id=coalesce(lead_id,excluded.lead_id)
        WHERE request_message_id IS NULL OR request_message_id IS excluded.request_message_id;
    END;
    CREATE TRIGGER IF NOT EXISTS wake_collab_run AFTER UPDATE OF status ON collab_tasks
    WHEN NEW.mode='async' AND NEW.chain_id IS NOT NULL AND OLD.status<>NEW.status
      AND (NEW.status IN ('completed','failed','cancelled') OR (NEW.status='paused' AND NEW.needs_decision IS NOT NULL))
    BEGIN
      UPDATE collab_runs SET cancelled=cancelled OR NEW.status='cancelled',
        pending_task_id=CASE WHEN EXISTS (SELECT 1 FROM collab_tasks WHERE chain_id=NEW.chain_id
          AND conversation_id=NEW.conversation_id AND session_id IS NEW.session_id
          AND mode='async' AND notify_bot_id IS NOT NULL) THEN NEW.id END
        WHERE conversation_id=NEW.conversation_id AND session_id=coalesce(NEW.session_id,'') AND chain_id=NEW.chain_id;
    END;
    CREATE TRIGGER IF NOT EXISTS record_task_attempt AFTER UPDATE OF attempt ON collab_tasks
    WHEN NEW.attempt>OLD.attempt
    BEGIN
      INSERT INTO task_attempts(task_id,attempt,actor_id,phase,started_at_ms)
        VALUES(NEW.id,NEW.attempt,CASE WHEN NEW.review_phase IS NOT NULL
          THEN coalesce(json_extract(NEW.acceptance_json,'$.reviewer.id'),NEW.owner_id) ELSE NEW.owner_id END,
          coalesce(NEW.review_phase,NEW.studio_phase,NEW.task_kind),NEW.updated_at_ms);
    END;
    CREATE TRIGGER IF NOT EXISTS close_task_attempt AFTER UPDATE OF status ON collab_tasks
    WHEN OLD.status='running' AND NEW.status<>'running' AND OLD.attempt>0
    BEGIN
      UPDATE task_attempts SET ended_at_ms=NEW.updated_at_ms, outcome=coalesce(NEW.needs_decision,NEW.pause_reason,NEW.termination_reason,NEW.status)
        WHERE task_id=OLD.id AND attempt=OLD.attempt;
    END;
    CREATE TRIGGER IF NOT EXISTS clean_collab_run AFTER DELETE ON collab_tasks
    BEGIN
      DELETE FROM task_attempts WHERE task_id=OLD.id;
      UPDATE collab_runs SET pending_task_id=(
        SELECT id FROM collab_tasks WHERE conversation_id=OLD.conversation_id AND session_id IS OLD.session_id
          AND chain_id=OLD.chain_id AND mode='async' AND notify_bot_id IS NOT NULL ORDER BY rowid DESC LIMIT 1
      ) WHERE pending_task_id=OLD.id;
      DELETE FROM collab_runs WHERE conversation_id=OLD.conversation_id AND session_id=coalesce(OLD.session_id,'')
        AND chain_id=OLD.chain_id AND NOT EXISTS (SELECT 1 FROM collab_tasks WHERE conversation_id=OLD.conversation_id
          AND session_id IS OLD.session_id AND chain_id=OLD.chain_id AND mode='async');
    END;
  `)
}

// Only previously queued notifications can wake a run after an upgrade.
function migrateChains(db: DatabaseSync) {
  db.exec(`
    UPDATE collab_tasks SET task_kind='decision' WHERE id GLOB 'task-review-*';
    INSERT OR IGNORE INTO collab_runs(conversation_id,session_id,chain_id,request_message_id,lead_id)
      SELECT conversation_id,coalesce(session_id,''),chain_id,request_message_id,
        CASE WHEN parent_task_id IS NULL THEN notify_bot_id END
      FROM collab_tasks WHERE chain_id IS NOT NULL AND mode='async'
      ORDER BY parent_task_id IS NOT NULL, notify_bot_id IS NULL, rowid;
    UPDATE collab_runs AS r SET cancelled=1 WHERE EXISTS (
      SELECT 1 FROM collab_tasks t WHERE t.conversation_id=r.conversation_id AND coalesce(t.session_id,'')=r.session_id
        AND t.chain_id=r.chain_id AND mode='async' AND status='cancelled');
  `)
  const exists = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?")
  // The saved report identifies each author and reviewer. A prompt or a task
  // ID alone cannot distinguish a studio from the retired general goal API.
  if (exists.get('goal_runs')) {
    if (exists.get('studio_inputs')) db.exec(`
      UPDATE collab_tasks AS t SET task_kind='studio', studio_phase=json_extract(a.value,'$.phase')
        FROM goal_runs g JOIN studio_inputs s ON s.goal_id=g.id,
          json_each(CASE WHEN json_valid(g.data) THEN g.data END,'$.attempts') a
        WHERE a.type='object' AND json_extract(a.value,'$.phase') IN ('work','review')
          AND t.id=json_extract(a.value,'$.taskId') AND t.owner_id=json_extract(a.value,'$.ownerId')
          AND t.chain_id=g.id AND t.conversation_id=g.conversation_id AND t.session_id IS g.session_id
          AND t.inspect_only=1 AND t.mode='async';
    `)
    // Keep unfinished standalone goals available for inspection. Never start
    // their orphaned assignments as ordinary room tasks or disturb a live lease.
    db.exec(`
      UPDATE collab_tasks AS t SET status='paused', pause_reason='interrupted'
        FROM goal_runs g WHERE t.chain_id=g.id AND t.conversation_id=g.conversation_id AND t.session_id IS g.session_id
          AND t.id=json_extract(CASE WHEN json_valid(g.data) THEN g.data END,'$.currentTaskId')
          AND t.task_kind<>'studio' AND t.mode='async' AND t.status IN ('pending','waiting');
    `)
  }
  if (exists.get('pending_task_summaries')) db.exec(`
    UPDATE collab_runs AS r SET pending_task_id=q.task_id FROM pending_task_summaries q
      WHERE r.conversation_id=q.conversation_id AND r.session_id=q.session_id AND r.chain_id=q.chain_id;
    DROP TRIGGER IF EXISTS queue_task_summary;
    DROP TRIGGER IF EXISTS remove_task_summary;
    DROP TABLE pending_task_summaries;
  `)
  if (exists.get('cancelled_task_chains')) db.exec(`
    UPDATE collab_runs AS r SET cancelled=1 FROM cancelled_task_chains c
      WHERE r.conversation_id=c.conversation_id AND r.chain_id=c.chain_id;
    DROP TRIGGER IF EXISTS remember_deleted_cancellation;
    DROP TABLE cancelled_task_chains;
  `)
}
