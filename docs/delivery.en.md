# Assignment and review

[简体中文](delivery.md) · [User guide](guide.en.md) · [Memory](memory.en.md) · [Assignment and review](delivery.en.md) · [Folders and permissions](workspace.en.md)

One member does the work and another checks it. New to this? Follow the [steps in the user guide](guide.en.md#assignment-and-review) first.

[Review delivery](#review-delivery) · [Questions](#answer-a-background-task) · [Checklist](#review-checklist) · [Tracking](#track-a-delivery) · [Paused reviews](#when-a-review-pauses) · [Check plans](#plan-checks-for-a-project) · [Queueing](#queueing-and-parallel-work)

## Give the room a project

Choose the project folder. Include a lead with access to Cete delegation tools, a developer with write access and a reviewer who can read the files. For online research, choose an Agent with search tools. You can set each member’s model and reasoning effort in the room.

Send “Research and improve this algorithm. Compare it with the original on the same held-out data. Make a beginner-friendly page and tell me how to open it.” To choose the lead, start with “@Lead please delegate …”. An assignment addressed to one Agent normally stays with that Agent.

The lead can run independent work in parallel and make later tasks wait for earlier results. It can also assign a read-only reviewer and allow 0–3 automatic revisions depending on difficulty. The default is one. Open **Side panel → Overview → Room tasks** to see actual assignments, evidence and blockers. The model decides whether to delegate. Command approvals still follow your permissions. If a specific reviewer or a fixed revision limit is required, use **Review delivery** below before sending.

The lead can collect different views while unrelated work continues. When an assignment raises an early decision, the lead can return before the whole team finishes. Reserve independent acceptance checks for steps that need a formal gate.

- A demonstrated defect can go back to the author for revision. When only evidence is missing, the lead can assign a separate check and have the reviewer assess the same draft with the new evidence. A changed file version requires confirmation.
- When the lead chose the review and left the revision limit unspecified, it can change the reviewer or request another revision after the default allowance, up to three revisions overall. Your explicit review conditions and limits stay in force.
- A retry keeps the task ID, dependencies and recorded feedback. Cete checks unfinished deliveries when reopened. If the effect of an operation is uncertain, inspect the workspace before repeating it.

One member usually answers a simple question directly. When the method is uncertain or a wrong assumption could undermine the project, the lead can ask a specialist for a proposal and a different member to challenge it. Making implementation depend on that review keeps work on hold during revisions until the proposal passes. To request this explicitly, add “Have another member review the plan and wait for approval before implementing.” For a group discussion without file changes, ask for a proposal only in the message. Session plan mode disables background delegation.

Each chain allows up to 24 background tasks, including reports to the members who assigned work. At the handoff depth limit, the lead can only report results and gaps. When a reviewer returns a long proposal, the author can refer to a redacted excerpt during revision or after a manual resume. Dependent tasks receive only the accepted version.

Recovery decisions apply only to the specific attempt that raised them. Cete does not automatically replay a command check during recovery.

**Before stepping away**, keep Cete running and check for pending command approvals. Reviewers can only inspect evidence. If an independent first run matters, assign a tester with the necessary tools to run the experiment on the frozen build, then have a reviewer check the results. Keep the author on development data and reserve the unseen test set for the tester. If you use an external experiment tool, have it save its inputs, results and SHA-256 hashes of tested files in a reference folder the team can only read. The reviewer can compare those records with the submitted files. Review may pause if only the author's account is available.

When the room has requested a final report and Cete exits between task completion and scheduling the report, reopening Cete can resume scheduling without rerunning finished tasks. Before publishing, Cete compares declared, independently reviewed files with the approved versions. A mismatch pauses the report. Check the latest files and request another review. Files outside that list and the quality of the result still need your attention.

### Read the team’s answer

The lead’s opening message stays in place as results arrive. Expand the line showing who submitted work, then select a member to see their contribution. Failures, requests for input and warnings about a changed decision stay visible. Independent replies you requested directly stay separate.

The lead gives you the conclusion in the conversation. Select a long report to read the original in the side panel, or choose **Expand in chat**. **Copy full text** copies the complete report. The panel also lets you download it. A branch keeps the excerpt if it has no access to the original task.

![Folded submissions, conclusion and open report](screenshots/en/team-report.png)

## Review delivery

Type `@name` and a task, then select **Add reviewer**. Cancel the arrangement to restore an unedited draft. After approval, click a filename for a read-only preview of UTF-8 text up to 256 KiB or PNG, JPEG, GIF and WebP images up to 4 MiB. Only files matching the reviewed fingerprint are shown. Suspected credentials are masked. Press Esc to close.

For independent review, choose **+ Message tools → Review delivery** in a room and type `@Writer @Editor List three launch milestones with dates and owners`. Check the agents above your draft. Click the retry tag to cycle between 0 and 3 revisions. The default is one. This applies to just this message.

- Both members share one background task. The reviewer cannot run commands, write files or delegate. Choose an Agent with read access to check workspace files. Chat and custom models can only check the supplied content. Reviews and revisions use additional model calls.
- The room receives the approved result. Open **Inbox → Tasks → View result** for submission previews, feedback, evidence and the approved text download. The archive excludes workspace files. Model judgments can be wrong. The worker runs the tests and the reviewer checks the evidence read-only.
- Each reviewer handles one review at a time. Queued tasks show **Waiting for review planning** or **Submitted, awaiting review**. The worker can take other work. Review starts automatically when the reviewer is free. Waiting consumes no revisions and does not repeat commands. SQLite temporarily holds the submission and receipts. Cete rechecks declared files before and after review. Command-only receipts cover the run at submission time.
- Pause, resume or cancel queued work. Additional instructions invalidate the old submission and return it to the worker. Queued work survives restart. Interrupted read-only reviews can retry after the lease expires. Exhausted revisions, changed files or invalid verdicts pause the task. Check the inbox and workspace before resuming. Previous file changes are not rolled back.

Common Chinese requests such as `@开发 修复登录，做完让 @测试 验收，最多返工两次。` offer a local suggestion. Click it to preview the assignment before sending. Suggestions make no model calls. Pressing Enter without accepting sends a normal message. Expand **View review history** on the final room reply, or filter **Tasks** by **Review delivery**.

For new room review assignments, expand **Original request** in **View review history** to compare the initial message text with the review notes. If the message is deleted, reopening the history shows that it is unavailable. Older tasks without a linked message omit this section.

Select **Try an example** to fill an editable draft with two room members. You decide when to send it.

Select **+ Message tools → Choose members** to assign the same task to specific members. Choose **Parallel** to start them together or **Sequence** to set their order. Select **Start work** to send or **Use in draft** to edit. For example, with Dev followed by QA, testing starts once Dev succeeds. Click the arrangement to cancel it. It clears after sending.

## Answer a background task

When a fact or decision blocks work, the worker can ask you. For example, “Should repeat purchases count orders or payments?” The task shows **Awaiting your answer**. Dependent tasks wait while unrelated work continues.

Click a choice above the conversation composer, in **Room tasks**, Tasks or the Inbox. You can also enter a custom answer and select **Answer and resume**. A new turn resumes the original task with its review plan and revision history. Questions and answers stay in the task timeline and go to the worker and reviewer. Keep credentials out of your answers. Questions survive refreshes and restarts, and accept only one answer each.

Read-only inspections, reviewers, custom endpoints and agents that deny this tool cannot ask this way. Ordinary chat and question marks in text do not suspend work. Answers grant no tool permissions.

## Review checklist

Choose **Review delivery**, mention two members and click **Add review item**. Put each requirement on its own line.

```text
@Analyst @Reviewer Compare repeat purchase rates across two months
Review item: Use the same definition in both months
Review item: Include numerators, denominators and recalculated rates
```

Use up to 12 distinct items, 256 characters per item and 3,000 in total. The task keeps the checklist. The reviewer supplies evidence and a verdict of met, unmet or unverified for each item. Missing items, duplicate IDs or conflicting decisions trigger one read-only retry and then pause. Valid returns use the existing revision budget. If you omit the checklist, pre-work planning in an existing project can propose one. Tasks without items keep the overall review. Check model judgments against the separate file and command records.

## Side panel and tasks that need you

- **Overview** keeps room tasks, notes, workspace and members together. **Flow** groups recent background tasks by assignment. Solid lines show prerequisites and dashed lines show delegation. Select a node to see its history, answer questions, add instructions, pause or resume.
- **Results** lists submissions awaiting review and completed background work. Expand an entry to see each review and the final text, download the text, locate the room message or inspect the workflow. A file preview still requires the reviewed fingerprint. Unpublished submissions cannot be downloaded. Earlier results load in batches of 30.
- When a background task in a room waits for you, it appears under **Needs you** at the top of the **Inbox**, and the room shows the reason in the sidebar. This covers questions, members who left, unexpected pauses and planning or review queues of 30 minutes or more. Answer a question right there, or select **View task** to open its node in the room. The blocked count covers direct dependents only. The entry disappears once it is resolved. The check runs locally, makes no model calls and never changes a task.

## Track a delivery

Expand a session in the sidebar to see what each member is doing, a file name when available, or who they are waiting for. Approvals and questions come first. Select a room task to open that member on the right. Parallel tasks appear side by side and sequential steps are numbered. In more complex workflows, solid arrows show dependencies and dashed arrows show delegation. Select a member to see progress, pause work or add guidance. Open **Run details** for the task ID and timeout. Select **View workflow** in the message to revisit completed work.

- Send `@Member /status` in a room to see that member’s public tasks in this session. Use `/pause`, `/resume` or `/cancel` to control a task. Include its ID when there are several, as in `@Dev /pause task-123`. Guidance always needs an ID and text, as in `@Dev /steer task-123 Keep the original data`. Room commands cannot list or control private consultations, silent tasks or internal studio stages.
- Open **Side panel → Overview → Room tasks**. Running tasks appear ahead of work waiting on dependencies. Each active-task request returns up to 200 items. If the list is incomplete, the panel shows a notice.
- Expand a task to see the result, review history and controls. The task stays open as its status changes. Pending questions continue syncing. When only ordinary paused tasks remain, use **Refresh room tasks** to check for changes from another host.
- **Command passed** requires both approval and a matching successful command result. Expand the task to see the original command and `exit 0`. Open **Review details** for feedback, a submission summary and verification records.
- On narrow screens, the file preview temporarily covers the conversation. Press **Esc** to return to the file button.

## When a review pauses

- A sandbox denial, a blocked child process or an unverifiable command result pauses the task without spending a revision. Cete follows the original job if it moves to the background. Inspect the job before rerunning it.
- A malformed verdict triggers one more read-only review, which may incur model charges. A second invalid verdict pauses the task. Check the environment before resuming. Send a new assignment to change the command.

## Plan checks for a project

Use **Review delivery** in an existing project room, e.g. `@Dev @QA Support paragraphs in help text while keeping old behavior`. Without explicit checks, the reviewer inspects the workspace read-only before the worker starts. Expand the task or receipt to see the saved plan. Rework and resume reuse it, and a changed workspace pauses delivery. Coverage is limited to selected files and tests. Missing regression coverage is marked. Empty managed workspaces keep the original review flow. Permissions and approvals still apply.

To **override the plan**, add separate lines such as `Deliverable file: src/login.ts` and/or `Check command: pnpm test` to the review request.

- List up to 64 paths relative to the primary room workspace, one per line, up to 64 MiB combined. Each regular file must be nonempty and unlinked. The check records size and SHA-256 without archiving file contents. Changes during review pause delivery. A hash alone proves neither correctness nor authorship.
- For cross-module changes, add a line such as `Project check: pnpm test:integration` using an existing regression command and declare at least one deliverable file. Each task accepts one local and one project check. Identical commands count once. Failed checks return the task to its owner within the retry limit. Every revision must pass all checks and independent review before dependent work starts. Foreground failures may include a redacted excerpt. Avoid sensitive output. Only listed files are fingerprinted. Coverage depends on the suite.
- Use repeatable commands only. The worker must use Agent mode and run each verbatim in the primary workspace. Cete never launches it independently. The command must exit successfully in this attempt. Background commands need an exit code tied to the original invocation, session and command. Terminal output and model claims cannot certify success. Declared files must exist before the command and match at review. Missing proof triggers revision or pause.
- When no test command is available, check the scope in the plan. Resuming repeats execution and review. Dispatch a new request to add checks.

## Queueing and parallel work

While a member is replying, paste a screenshot and press **Enter** to queue it. To start work with another member at the same time, begin your message with a mention such as `@QA Check the login flow` and click **Run in parallel**. Expand the background tasks above the composer to check progress or add instructions.

Messages you send are saved on this device first. Reopen the conversation to edit, remove or prioritize queued messages. Prioritizing leaves current work running. Busy native agents take turns across conversations. Check history before resending an interrupted message. Ordinary mentions start independent requests. Use **Steer** or include the task ID to update an existing task.

- Use `@Dev progress` for a status update or **Steer** on a task to add instructions.
- Agents coordinate their file tools by file target. Patches claim all destinations before writing. Other files can proceed independently. This does not cover shell commands or external editors. A patch that has started writing has no automatic rollback.
- Select **Read-only review** in Tasks to limit a task to inspection tools. Shell commands, writes and delegation are blocked. Assign any fixes separately. Other processes can still change files.
- Task objectives and final results are stored in full in local SQLite. The task panel and Inbox load long text on demand and offer a plain-text download. Agents with tool access can read task instructions and upstream results using `cete_task_status` and continue at `nextOffset`. Page size does not limit model output.
- Background tasks checkpoint the last five tool names and statuses plus a redacted output excerpt after tool results and once per second when output changes. An expired host lease or a reported file version conflict pauses the task and triggers an Inbox notice. Check workspace changes and external actions before resuming. Checkpoints cannot roll back files or guarantee exactly-once effects.
- Use `@Dev pause` and `@Dev resume`. Resuming starts a new turn with the original task, additional instructions and existing workspace files. Dependent tasks keep waiting during a pause.
- Use `@Dev cancel` to stop the task and its waiting dependents. If a member has several tasks, specify the task ID shown in chat or use the controls on the task card.

## Host integration

This section is for developers who embed Cete in their own host.

- Hosts can register an independent check with `runtime.registerTaskVerifier(id, verify)` and pass `verifierId` to `dispatchAsyncTask`. Only acceptance releases dependencies and delivers completion notices. Rejection, exceptions, timeouts and unregistered verifiers pause the task. Ordinary tasks still complete on execution. Only tasks that pass a registered check display “Verification passed”.
- Hosts can generate criteria before dispatch and allow up to three automatic revisions for explicitly retryable issues. Revisions are off by default. Expand a task to inspect criteria, revision history and evidence. If the verifier supplied text artifacts, download the accepted version as JSON. Deleting a task removes its version. Archiving leaves the workspace untouched. See the [integration example](../evals/README.md).
