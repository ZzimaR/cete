# @cete/core

Execution and persistence for Cete. See [the contribution guide](../../CONTRIBUTING.en.md) or [中文代码地图](../../CONTRIBUTING.md).

## Trace a request

1. The host uses [@cete/core/host](src/host.ts) to create the store and runtime. [routes.ts](src/routes.ts) combines domain handlers once. [routes/http.ts](src/routes/http.ts) handles request parsing, session selectors and error codes.
2. [CeteRuntime](src/engine.ts) owns service lifetimes and foreground runs. [ConversationRuns](src/collaboration/conversation.ts) runs a direct message or room from first speaker to last, and [speaker routing](src/collaboration/router.ts) chooses the initial speakers when the user has not specified them. [Speaker turns](src/turns/speaker.ts) and [teammate turns](src/turns/teammate.ts) build context and select a model and execution mode.
3. [Collaboration schemas](src/collaboration/tool-schemas.ts) define model-visible names, arguments and descriptions. [Tool access](src/collaboration/turn-tools.ts) determines eligibility. [CollaborationService](src/collaboration/service.ts) resolves teammates and manages private consultations. Chat and Agent retain their own execution and cancellation adapters.
4. [BackgroundTasks](src/tasks/background.ts) claims queued work and hands it to [TaskExecutor](src/tasks/executor.ts). [Continuation](src/tasks/continuation.ts) handles dependent tasks, handoffs and notifications to the task requester. [Decisions](src/tasks/decisions.ts) lets the requester resolve a specific attempt while unrelated branches continue. [StudioRuns](src/studios/runs.ts) uses the same executor for studio stages.

   [Run storage](src/tasks/coordination-schema.ts) scopes each chain by conversation and session. Task rows define progress. A run remembers the requester, cancellation and pending wake-up. An attempt records each worker or reviewer lease. A decision names the exact affected attempt, so an old decision cannot reopen a newer revision. [Delivery](src/tasks/delivery.ts) queues the receipt with the result and retries publication with a stable message ID. [Coda](src/memory/) can recall published, accepted work as a reference for a later conversation in the same project.

## Memory and tasks

[CeteMemoryService](src/memory/service.ts) saves, edits and recalls memories. [Cete Coda](../../docs/coda.md) ranks authorized evidence in the current request.

| Part | Owner |
| --- | --- |
| `memory.coda` | [coda/](src/memory/coda/index.ts) indexes local chat references, verifies originals, masks corrections, filters the live history window and handles calendar reminders |
| `memory.scoped` | [scoped.ts](src/memory/scoped.ts) reads what one user, agent or room may see |
| `memory.sources` | [sources.ts](src/memory/sources.ts) tracks where a memory came from |
| `memory.agreements` | [learning/agreements.ts](src/memory/learning/agreements.ts) keeps commitments and decisions between agents |
| `memory/recall/` | [recall/retrieval.ts](src/memory/recall/retrieval.ts) runs scoped BM25/FTS5, semantic selection and freshness judgment |
| `memory/learning/` | [learning/extraction.ts](src/memory/learning/extraction.ts) handles model extraction, lessons, consolidation, organization and feedback |

[CeteTaskInboxService](src/tasks/service.ts) creates and changes tasks. `tasks.runs` in [runs.ts](src/tasks/runs.ts) covers claims, leases, checkpoints and reviews. `tasks.inbox` in [inbox.ts](src/tasks/inbox.ts) covers messages to the user. [Task visibility](src/tasks/visibility.ts) governs room commands, model reads and dependencies. Only authorized readers can page a private task. The [task schema](src/tasks/schema.ts) installs the coordination tables and [records.ts](src/tasks/records.ts) maps task and inbox rows.

[Acceptance](src/tasks/acceptance.ts) states what a review must decide. [Delivery audit](src/tasks/delivery-audit.ts) verifies the declared files and commands. [File preview](src/tasks/file-preview.ts) shows file contents in the interface.

## Other folders

| Folder | Contents |
| --- | --- |
| `context` | Builds the context of each turn, keeps it within the token budget and compacts long chats |
| `runtime`, `tools` | Model streams, the agent loop and its compaction, tool definitions and validation |
| `turns` | One reply: its prompt, permissions, plan mode and the steps people see |
| `execution` | Run queue, folder locks, file writes, text edits and change history |
| `messages`, `sessions` | Outgoing queue and the message history of each session |
| `skills` | Choosing, drafting, importing and exporting skills |
| `studios` | [Guided research and data reports](../../docs/studios.en.md) with read-only stages, review and ZIP export |

## Change data safely

[CeteStore](src/store.ts) coordinates cross-domain writes, session history and workspace access. [Roster](src/storage/roster.ts) owns bot edits and public projections. [Projects](src/storage/projects.ts) give each folder a fixed id and one copy of its notes, and sessions and memories refer to that id. [Grants](src/storage/grants.ts) validate directories and write access. [Attachments](src/storage/attachments.ts) own files and their index. [SkillStore](src/skills/store.ts) keeps version history and removes deleted bindings under the store lock.

Keep Electron imports in `apps/desktop`. Test permission failures, cancellation, recovery and data isolation alongside successful calls. Use `pnpm run verify` from the workspace root.
