# Session storage for host implementers

A target is an agent or a room. A work session owns one history within that target. A run consumes one turn. The temporary session used by a DSH agent is a separate execution identifier.

## Store contract

```ts
const session = store.createSession(targetId, { title: 'Review', clientRequestId })
const ref = { targetId, sessionId: session.id }
const page = store.getMessagePage(ref, { limit: 50 })
const checkpoint = store.getCompaction(ref)
```

Use an exact roster ID. The caller must authorize access to the target before calling the store. The store verifies that the session belongs to that target. Retrying create with the same request key on the same target returns the original record, even after a rename. Use a fresh key for a new session. This deduplicates creation only. It does not deduplicate sending a message.

- A string history argument retains legacy behavior. The explicit reference requires both IDs. Missing, invalid or cross-target session IDs in an explicit reference fail closed. Copy the reference at dispatch and retain it across callbacks.
- `getSession(targetId)` resolves the original conversation. `listSessions(targetId)` returns all sessions including archives, ordered by latest message time or creation time. The legacy record has a stable ID and a blank default title for client localization.
- The original session stays writable for old clients. A named archive stays readable. Restore it before editing its history. A global history cleanup includes archives, retains session metadata and does not delete uploaded files unless attachment cleanup is selected separately.
- An unscoped search, roster preview and team activity retain their original view of legacy histories. Pass the explicit reference to search a specific session. Send the returned prefix with the cursor and discard any cached page when the store indicates a reset.

## Storage and locking

The reusable catalog lives in `packages/contracts/src/sessions/catalog.ts`. Use it in either host and run `packages/core/src/sessions/history.ts` in a Node process. The host supplies I/O, errors, authorization and locks. Use `packages/core/src/session-files.ts` as the file adapter reference.

Opening an old profile preserves its JSON histories. Listing may rebuild derived preview indexes. The first metadata mutation writes `sessions/<sha256(targetId)>/index.json`. Default histories live under `history/`, named histories beside their catalog. Each session owns a SQLite database and a separate compaction checkpoint. A catalog that is not valid JSON is copied to `damaged/` and rebuilt from the histories beside it, with read-only permission and no project folder. A catalog with an unknown version or invalid records remains an error for its own target only.

On first write, under the cross-host store lock, import the old array into a temporary database in the same directory. Compare the decoded rows, apply the change and run SQLite quick_check before publishing the closed file by rename. Keep the old array as `.json.pre-sqlite` until the history is rewritten. Do not silently reimport a backup if a migrated file disappears. Pause all hosts and back up the whole directory before upgrading. Never mix writers across the migration boundary. Downgrades require the original profile.

Append inserts one message with a cumulative usage snapshot and cursor prefix. Page reads share a transaction. A prefix from a pre-migration page can reset once. Trigram FTS narrows substring matches when available, with an exact substring check and a scan for short queries. Edits that invalidate prefixes rebuild the affected session transactionally. Removed text is overwritten in the file (`secure_delete`), the search index is built again, and copies from before the migration are deleted. Clearing also compacts the file. Model context limits do not delete persisted rows. A failed preview is shown as unavailable and does not authorize replacing unreadable history.

The foreground run owns a session claim through `store.claimRun(ref)`. The original conversation and its explicit legacy ID share a lock. A competing run in the same session returns 409. Other sessions of the same target can run concurrently. Target-wide maintenance must also exclude active sessions. Release claims in a finally block and keep the synchronous store lock short. See `test/session-concurrency.test.ts`.

## Dispatch and recovery

The HTTP API and workbench support named sessions. Pass the bound reference through event streams, queued sends, retries, attachment access, background tasks, inbox navigation and memory attribution. Omitting the session ID selects the original conversation. Callers must handle a missing or archived session explicitly. Never redirect a failed named-session request to the original history.

A session may select a project directory or inherit the target's directory. Separate histories do not guarantee separate files. The workspace write coordinator serializes conflicting controlled writes and shell commands. Project grants and clean context are independent. Clean sessions disable long-term memory reads and writes. In the Atlas trial, verified private quotes also require matching session provenance. See [the integration report](atlas-value.md) and the session runtime and project tests.
