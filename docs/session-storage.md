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

The reusable catalog and history live in `src/shared/sessions`. Use the catalog in either host and run the history module in a Node process. The host supplies I/O, errors, authorization and locks. Use `src/host/session-files.ts` as the file adapter reference.

Existing files under `history/` stay in place. Listing an old installation can rebuild derived preview indexes, but does not rewrite messages, compactions or create a session catalog. The first metadata mutation writes `sessions/<sha256(targetId)>/index.json`. Each named UUID has its own messages, derived preview and compaction in this directory. A damaged catalog is an error. Do not regenerate it from a guessed target. Back up the whole data directory together before downgrading. Old builds cannot see the named histories or maintain their lifecycle.

Preserve the target-wide execution claim across sessions until execution and workspace writes can be isolated. Take the target claim before the synchronous store lock when both are needed. Do not nest store locks. The actor that owns a run must propagate the bound reference to history writes, retries and compaction. Release the claim in a finally block.

## Rollout boundary

The current HTTP routes and agent execution path only operate on original conversations. The routes reject explicit session selectors to avoid silently routing a future client to the original conversation. This change does not enable a new client feature.

Before enabling named-session sends, carry the reference through run events, the outbox, tool history access, tasks, inbox callbacks, attachment checks and memory attribution. Verify isolation on actual model inputs with deterministic providers. Different histories do not isolate a shared working directory or automatically disable long-term memory.
