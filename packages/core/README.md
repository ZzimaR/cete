# @cete/core

Shared execution and persistence for Desktop and DSH. See [the contribution guide](../../CONTRIBUTING.en.md) or [中文代码地图](../../CONTRIBUTING.md).

## Trace a request

1. The host uses [@cete/core/host](src/host.ts) to create the store and runtime. [routes.ts](src/routes.ts) combines domain handlers once. [routes/http.ts](src/routes/http.ts) handles request parsing, session selectors and error codes.
2. [CeteRuntime](src/engine.ts) owns service lifetimes, foreground runs and room orchestration. [Speaker turns](src/turns/speaker.ts) and [teammate turns](src/turns/teammate.ts) build context and select a model and execution mode.
3. [Collaboration schemas](src/collaboration/tool-schemas.ts) define model-visible names, arguments and descriptions. [Tool access](src/collaboration/turn-tools.ts) determines eligibility. [CollaborationService](src/collaboration/service.ts) resolves teammates and manages private consultations. Chat and Agent retain their own execution and cancellation adapters.
4. [TaskExecutor](src/tasks/executor.ts) executes durable work. [Continuation](src/tasks/continuation.ts) handles dependent tasks, handoffs and coordinator wakeups. [GoalService](src/tasks/goals.ts) advances multi-step objectives.

## Change data safely

[CeteStore](src/store.ts) coordinates cross-domain writes, session history and workspace access. [Roster](src/storage/roster.ts) owns bot edits and public projections. [Grants](src/storage/grants.ts) validate directories and write access. [Attachments](src/storage/attachments.ts) own files and their index. [SkillStore](src/skills/store.ts) keeps version history and removes deleted bindings under the store lock.

Keep SDK and Electron imports in the host adapters. Test permission failures, cancellation, recovery and data isolation alongside successful calls. Use `pnpm run verify:all` from the workspace root.
