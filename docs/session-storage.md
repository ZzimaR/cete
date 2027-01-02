# Session storage

[简体中文](#简体中文)

A target is an agent or a room. A work session owns one history within that target. A run consumes one turn. The temporary session of an agent run is a separate execution identifier.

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

The reusable catalog lives in `packages/contracts/src/sessions/catalog.ts`. Run `packages/core/src/sessions/history.ts` in a Node process. The host supplies I/O, errors, authorization and locks. Use `packages/core/src/session-files.ts` as the file adapter reference.

Opening an old profile preserves its JSON histories. Listing may rebuild derived preview indexes. The first metadata mutation writes `sessions/<sha256(targetId)>/index.json`. Default histories live under `history/`, named histories beside their catalog. Each session owns a SQLite database and a separate compaction checkpoint. A catalog that is not valid JSON is copied to `damaged/` and rebuilt from the histories beside it, with read-only permission and no project folder. A catalog with an unknown version or invalid records remains an error for its own target only.

On first write, under the cross-host store lock, import the old array into a temporary database in the same directory. Compare the decoded rows, apply the change and run SQLite quick_check before publishing the closed file by rename. Keep the old array as `.json.pre-sqlite` until the history is rewritten. Do not silently reimport a backup if a migrated file disappears. Pause all hosts and back up the whole directory before upgrading. Never mix writers across the migration boundary. Downgrades require the original profile.

Append inserts one message with a cumulative usage snapshot and cursor prefix. Page reads share a transaction. A prefix from a pre-migration page can reset once. Trigram FTS narrows substring matches when available, with an exact substring check and a scan for short queries. Edits that invalidate prefixes rebuild the affected session transactionally. Removed text is overwritten in the file (`secure_delete`), the search index is built again, and copies from before the migration are deleted. Clearing also compacts the file. Model context limits do not delete persisted rows. A failed preview is shown as unavailable and does not authorize replacing unreadable history.

The foreground run owns a session claim through `store.claimRun(ref)`. The original conversation and its explicit legacy ID share a lock. A competing run in the same session returns 409. Other sessions of the same target can run concurrently. Target-wide maintenance must also exclude active sessions. Release claims in a finally block and keep the synchronous store lock short. See `test/session-concurrency.test.ts`.

## Dispatch and recovery

The HTTP API and workbench support named sessions. Pass the bound reference through event streams, queued sends, retries, attachment access, background tasks, inbox navigation and memory attribution. Omitting the session ID selects the original conversation. Callers must handle a missing or archived session explicitly. Never redirect a failed named-session request to the original history.

A session may select a project directory or inherit the target's directory. Separate histories do not guarantee separate files. The workspace write coordinator serializes conflicting controlled writes and shell commands. Project grants and clean context are independent. Clean sessions disable long-term memory reads and writes. Cete Coda verifies the session and project before using a private quote. See [memory and sources](memory.en.md#cete-coda) and the session runtime and project tests.

## 简体中文

会话对象可以是智能体或群聊。每个工作会话在对象下保存一份独立历史，每次运行占用一轮。智能体执行时使用单独的临时会话标识。

### 存储契约

调用方式参见[示例](#store-contract)。调用者须在访问存储前确认用户有权访问对应对象，并传入名册里的准确 ID。存储层核验会话属于该对象。重复提交相同的创建请求键会返回原记录，改名后也一样。创建新会话时要用新的键。这个规则只用于会话创建，发送消息有独立流程。

- 只给历史接口传字符串时会沿用旧行为。显式会话引用必须带上两个有效 ID。ID 缺失、无效或属于其他对象时拒绝操作。派发时复制引用，后续回调继续使用这份引用。
- `getSession(targetId)` 解析原始会话。`listSessions(targetId)` 返回包括已归档记录在内的所有会话，按最新消息时间或创建时间排序。旧会话有固定 ID，默认标题留空，由客户端本地化。
- 原始会话对旧客户端仍可写。具名归档仍可读，编辑前须恢复。全局清理包含归档，保留会话元数据，仅在另行选择清理附件时才删除上传文件。
- 未限定会话的搜索、名册预览和团队动态继续使用原始会话视图。查询指定会话要传入显式引用，游标带上返回的前缀。存储提示重置时丢弃缓存页。

### 存储与锁

共享目录逻辑位于 [catalog.ts](../packages/contracts/src/sessions/catalog.ts)。[history.ts](../packages/core/src/sessions/history.ts) 在 Node 进程中运行，I/O、错误、授权和锁由宿主提供。文件适配器见 [session-files.ts](../packages/core/src/session-files.ts)。

打开旧配置会保留 JSON 历史。列表读取可重建派生的预览索引。第一次修改元数据会写入 `sessions/<sha256(targetId)>/index.json`。默认历史放在 `history/`，具名会话放在目录文件旁。每个会话有独立的 SQLite 数据库和压缩检查点。无法读取的 JSON 目录复制到 `damaged/`，再从旁边的历史重建为只读且未绑定项目的会话。目录版本未知或记录无效时，错误仅影响该对象。

第一次写入时在跨宿主存储锁内把旧数组导入同一目录的临时数据库。对照解码结果，应用修改，运行 SQLite 的 `quick_check`，再关闭并重命名发布。重写历史前保留 `.json.pre-sqlite`。已迁移的文件丢失时报告错误。升级前停掉所有宿主并备份整个目录。升级前后的宿主不能同时写入，降级时恢复原配置。

追加操作写入单条消息、累计用量和游标前缀。分页共用事务。旧前缀可在迁移后重置一次。可用时先以 trigram FTS 缩小范围，再核对精确子串，短词直接扫描。改动使前缀失效时在事务内重建。删除内容通过 `secure_delete` 从文件中抹除，随后重建搜索索引并删除旧迁移副本。清空也会压缩文件。模型上下文上限不删除已保存的消息。预览失败时显示不可用，保留原历史。

前台运行通过 `store.claimRun(ref)` 领取会话独占权。原始会话与它的显式旧 ID 共用同一把锁。同一会话的并发运行返回 409，可同时运行同一对象的其他会话。跨会话维护也要排除正在运行的会话。在 `finally` 中释放占用，缩短持有同步存储锁的时间。参见 [session-concurrency.test.ts](../test/session-concurrency.test.ts)。

### 派发与恢复

HTTP API 和工作台均支持具名会话。流式事件、排队发送、重试、附件访问、后台任务、通知跳转和记忆归因都要使用绑定的引用。省略会话 ID 会选择原始会话。调用者须显式处理不存在或已归档的会话，错误时不能回退到原始会话。

会话可自选项目目录，也可继承会话对象的目录。不同历史仍可能共用文件。工作区写入协调器会串行处理冲突的受控写入和命令。项目授权和干净会话相互独立。干净会话停用长期记忆读写。Cete Coda 使用私有引用前会核对会话及项目。详见[记忆与来源](memory.md#cete-coda)、会话运行时和项目测试。
