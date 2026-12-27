# Cete user guide

[Home](../README.en.md) · [简体中文](guide.md) · [Changelog](../CHANGELOG.md#english)

> The DSH plugin is the only officially released edition. DSH Desktop is a plugin host. The standalone Cete desktop app is planned for Windows and macOS and has no public release yet. Standalone desktop instructions below apply to development builds.

[Get started](#get-started) · [Demos](#demos) · [Atlas trial](#trying-atlas-quote-recall) · [Review](#assignment-and-review) · [Usage](#usage-and-budgets)

## Install

Cete supports DSH Web and Desktop with DeepSeek Harness `>=0.2.2-rc.5 <0.3.0 || >=0.3.0-rc.2 <0.4.0`.

1. In DSH, open **Plugins → Add plugin**.
2. Enter `dsh-cete` as the package name, then select **Install**.
3. Enable the plugin if prompted, then open **Cete** in the sidebar. Restart DSH if prompted.

Use the links at the top of this page to switch the documentation language. The workbench follows the language in DSH Settings → General: Simplified Chinese or English.

**Upgrading from v0.2.3** — Wait for file writes to finish. Stop every host sharing the profile and back up `$DSH_HOME/cete` and external project folders. Start DSH, update Cete in Plugins and restart. SQLite upgrades on first use. Your messages stay in their original sessions. Check rooms, folders and Inbox before resuming interrupted work. To downgrade, keep a separate copy of the new data and restore the old package with its pre-upgrade backup.

<details>
<summary>Install from a GitHub release or a local build</summary>

If Cete is missing from search, enter `dsh-cete` directly or paste the [latest release package](https://github.com/ZzimaR/cete/releases/latest/download/dsh-cete.tgz) URL into the package field. To build from source, run these commands in Bash.

```bash
git clone https://github.com/ZzimaR/cete.git
cd cete
pnpm install --frozen-lockfile
bundle_dir="$(mktemp -d)"
version="$(node -p 'require("./package.json").version')"
pnpm pack --pack-destination "$bundle_dir"
printf '%s\n' "$bundle_dir/dsh-cete-$version.tgz"
```

For Web, install with `dsh plugin --profile web add "$bundle_dir/dsh-cete-$version.tgz"` and restart the Web host. In Desktop, select the package or enter its URL in the app.

</details>

## Get started

![Butler and model setup on a fresh profile](screenshots/en/butler-home.png)

A fresh Desktop or DSH profile starts with **Cete Butler**. Connect a model when asked, then type your goal or choose a task. Examples fill in a draft and wait for you to send it. On Desktop, you can explore without a key. If a key is missing when you send, the setup prompt keeps your draft.

- **Open a project** starts a read-only session with Orca. Choose a folder on Desktop or enter an absolute host path in DSH. This action requires host support for read-only permissions. Canceling the picker leaves the roster unchanged.
- **Turn notes into key points and action items** opens a fresh session with Lumi. Paste your material or attach a file.
- **Watch two agents write a notice together** opens the review room with a draft for Lumi to write and Moby to review. Edit the request before sending.

Every empty session offers a few starter prompts like these, chosen for the agent or room. Select **Show others** for more or **Hide these** to put them away. Bring them back under **Settings → Input & notifications**.

**Crew Dock** opens on the agents you have, with their state and last work. Select one to open its page. Find new ones under **Hire** and **Team templates**. Every entry previews first: what it does, what it can touch and which agents it adds. Nothing is created until you select **Add**. Existing agents retain their settings. Upgrades keep the current roster and history. On a new profile, scripts targeting sample names or IDs must first add the relevant template. Adding the council template also creates any missing members among Moby, Orca and Lumi.

1. Ask **Cete Butler** to set up a room or start from blank in **Crew Dock**.
2. Choose **Chat** for analysis and writing, or **Agent** for work that needs DSH tools or workspace files.
3. Open a direct message from **Agents** or a shared workspace from **Rooms** in the sidebar. In rooms, use `@name` to choose the first teammate or let Cete route the request.

Settings, the light and dark switch, usage and the guide are all in the profile menu at the bottom left. `Ctrl+,` opens Settings directly. Under **Settings → Appearance → Colors**, choose **Sea mist** (default) or **Warm white**. Each has a light and a dark version.

Select your profile at the bottom left and open **Guide** to try parallel work, handoffs and reviews, or jump to workspace settings, memory, skills and schedules. Examples use your room’s teammates and fill in a draft. You choose when to send it. Your own avatar, which can be an uploaded photo, and nickname are in the same menu and stay on this device.

### Choose agents and teams

![Team templates in Crew Dock](screenshots/en/templates.png)

Open **Crew Dock** and choose **Hire** or **Team templates**. Describe what you need to generate a draft with the DSH model, or use a built-in template offline. For a team template, add or remove members, choose the lead and edit each role before saving everything together. Cete opens the new conversation. For an existing agent, preview a role template under **Instructions** on its page. You can undo a replacement before saving.

Every agent has its own page. Hover over it in the sidebar and select edit, or select it in Crew Dock. The page has five tabs:

- **Overview**: what it is doing, what needs you, the next scheduled run, recent work and changed files, and its rooms.
- **Memory**: standing notes and the lessons it has gathered.
- **Files and access**: run mode, permissions, folders and blocked tools.
- **Schedule**: its own scheduled tasks.
- **Instructions**: name, system prompt, model, skills, avatar and reply limits. The avatar can be a pixel creature, a letter or an uploaded photo. Choose **Upload photo**, then drag and zoom to pick the area. Room settings offer the same for rooms.

A save bar appears at the bottom after a change. Leaving with unsaved changes asks first.

For example, give an analyst ongoing responsibility for checking denominators and preserving raw data. Put quarterly aggregation in the project guidelines. Specify the files, evidence and recipient in each assignment. Select **Read-only review** for background reviews that must prevent edits. This also disables shell commands and further delegation.

The agent page distinguishes changes to identically named files in different projects. It samples recent replies and lists up to five files. If a source is unavailable, you can still inspect the rest and retry.

## Demos

These recordings show v0.3.2 in DSH Web with sample conversations, files, approvals and tasks in an isolated profile. The opening demo streams scripted replies from a local model fixture. Its test results illustrate the workflow.

### 1. Diagnose a problem in a DM

Two invitations arrived. Ask Orca to compare request IDs and timestamps. Click the name at the top to browse sessions, or the avatar in a reply to inspect the member.

<details>
<summary>Open the session list and inspect Orca’s profile</summary>

<img src="screenshots/en/dm.gif" alt="Open the session list and inspect Orca’s profile" width="940">

[View still](screenshots/en/dm.png)
</details>

### 2. Choose independent replies or a handoff

Type `@Orca and @Lumi assess launch risks independently.` Switch the order above the composer if you want the second member to read the first reply before answering.

<details>
<summary>Switch between simultaneous and sequential replies</summary>

<img src="screenshots/en/team-relay.gif" alt="Switch between simultaneous and sequential replies" width="940">

[View still](screenshots/en/team-relay.png)
</details>

You can also write `@Orca fix the duplicate invites, then @Lumi verify the change.` When an Agent has produced workspace files, click their names in the reply to inspect the implementation and test notes alongside the conversation.

<details>
<summary>Follow a room handoff and open file previews</summary>

<img src="screenshots/en/software-feature.gif" alt="Follow a room handoff and open file previews" width="940">

[View still](screenshots/en/software-feature.png)
</details>

### 3. Ask a coordinator for a launch recommendation

Check the collaboration mode next to the room title. The coordinator can ask the developer to confirm the scope and the reviewer to verify retries before recommending a rollout plan.

<details>
<summary>Inspect the coordinator mode and team feedback</summary>

<img src="screenshots/en/team-coordinator.gif" alt="Inspect the coordinator mode and team feedback" width="940">

[View still](screenshots/en/team-coordinator.png)
</details>

### 4. Check which memories reached a reply

Open the sources line below a reply to inspect a saved travel budget preference. Open **More → Memory** to check its scope. This English example uses standard recall. The separate Atlas trial applies to Chinese DMs.

<details>
<summary>Inspect the travel preference and open Memory</summary>

<img src="screenshots/en/memory.gif" alt="Inspect the travel preference and open Memory" width="940">

[View still](screenshots/en/memory.png)
</details>

- **User memory** holds preferences across conversations, such as putting essential information in on-screen captions.
- **Agent memory** holds experience tied to one specialist.
- **Room memory** holds decisions scoped to a room. For instructions every member should see on each turn, use **Room Notes** in the room panel.

Open **Memory** on the agent page. The switch controls the standing instructions you write. You can save the text while the switch is off. Agent experience is retrieved separately when relevant. Under **Room memory**, edit shared notes and choose whether members can use their own agent memory. Turning this off preserves room notes and shared records. DM-only records stay out of rooms.

After a member lists numbered options in a room, you can reply to the same member with “就用第二种吧” (use the second option). With background extraction enabled, Cete can capture a lasting decision for that room. Suggest mode asks for confirmation, auto mode can save new entries, and manual mode skips extraction. Content changes and proposed archives put the old record on hold. Confirming applies the change and dismissing restores the original. These actions take effect immediately. Use **Save** for notes and switches.

Background workers and reviewers independently retrieve memories using the task objective, guidance, user answers and review criteria. They can check the same confirmed room rules while keeping their own agent experience separate. Reviewers still need to verify deliverables and files.

Choose **Save as memory** on a room message. Keep the room scope and decision type to add an optional rationale and conditions for reconsideration. For example, pause a study because all samples passed and revisit if new independent failures appear. These notes are saved and edited with the decision. Current instructions take precedence. Old decisions cannot grant permissions or schedule reminders.

Room review details show the count of common room memories when available. Matching uses record IDs, not versions. Private agent records are excluded. No notice does not imply independence, and loading a record does not prove use.

#### Trying Atlas quote recall

Open **More → Memory**, then **⋯ → Memory settings** at the top right. Under **How to remember what you say**, choose **Remember automatically and quote me in Chinese direct chats (trial)**. The background model it needs turns on with it. Choose **Ask me first** or **I save things myself** to stop. The default is **Ask me first**. To remember automatically without quoting, turn off **Quote me in Chinese direct chats** under **Advanced**. Checking short messages with the background model consumes model quota. Atlas selects evidence locally. Your chosen model still generates the reply.

In a Chinese DM, try “我买的海岛套票实付320元。入场要走西门。” followed by “更正，我买的海岛套票实付230元。” Once both quotes are saved, ask “我的海岛套票实付多少，走哪个门？” Open **Used things you said** below the reply to check the excerpts and dates. The arrow after a quote (**View original**) jumps to the message and loads earlier chat as needed. You will see a notice if the message was deleted. In **More → Memory**, quotes are grouped by session. After a correction, only the outdated sentence is struck through, with the newer wording below it. A loaded quote cannot establish that the answer is correct. Use **Manage memory** to edit, archive or delete an incorrect entry.

- **Mention plans during chat** allows the agent to mention today's plans during a suitable pause. You can still ask about plans when it is off. Dates use the host's local day. Similar events may be confused or missed. Use **Scheduled tasks** for timed delivery.
- Quote memories are left out of content meant for other people, messages with credentials, messages over 1,600 characters, and turns where you ask not to bring up the past. Recent chat is kept. If you ask to use only the current message, both are left out. A note below the reply gives the reason.
- Atlas draws evidence from authorized quotes in this session. The live conversation still has short-term context. This path skips older compressed summaries. Standing notes, pinned preferences and independent notes retain their own scopes. Clean sessions omit long-term memory.
- Mixed input containing Han characters also takes this path. English-only requests, rooms, teammate consultations and background tasks keep their existing retrieval. Room sharing follows room settings.
- Turn off **Quote me in Chinese direct chats** to restore the previous retrieval path and keep saved data. To stop automatic saving, choose **I save things myself**. Existing conversations and the sources below replies remain available.

![Remembering and quoting selected, with mentions of today's plans off](screenshots/en/atlas-settings.png)

#### Semantic recall and retention

**Settings → Agent defaults → Advanced** includes a **Semantic recall** switch, disabled by default. When keyword results are weak, the background model can select relevant excerpts visible to the current agent. This can add one model request per context, increasing latency and usage. Disabling the background model also disables semantic recall. Workers and reviewers retrieve independently. The submission itself is excluded from review queries. Open the sources line below a reply to see semantic matches.

- Memories are kept indefinitely by default. Choose a fixed end date or an inactivity period when creating or editing one. Loading an entry into context or finding it through the agent search tool renews an inactivity period. Browsing the list does not. Pinned records also respect expiry.
- In **Memory → Filter → Expired**, review the content and retention settings before saving to reactivate a memory. Expiry and archiving stop recall. Existing chats, tasks and reviews remain intact.
- Open **⋯ → Details → Revision history** on an updated memory to inspect up to five previous versions. **Edit from this version** fills the editor for review before saving. Historical text does not participate in automatic recall. Changing visibility or permanently deleting the memory clears its versions.

#### Review lessons in the Memory page

Memories are grouped by where they are used, such as “Used in every conversation”, or a session marked “Only in this session”. Point at a memory to view its original message, pin it or edit it. Other actions are under **⋯**. On a phone, tap **⋯**. Search by keyword, or pick one agent or room. **Filter** covers memories that need review, archived and expired ones, lessons, and types. A notice above the list appears when something needs your review. Paused recall and conflicting judgments are noted under the entry. **⋯ → Details** shows default guidance, last use and any review evidence, feedback or revisions.

**Automatic organization** checks recent memories in one audience after group conversations, DMs and background tasks. With the suggest or auto write policy and an enabled background model, changes to the selected versions can trigger model calls and consume quota. Manual mode or disabling the background model stops new scans. Review results in the Memory page.

- **Suggested summary** lets you inspect sources, edit the draft, accept or dismiss. Even auto mode requires confirmation. Check defaults, exceptions, numbers and scope.
- **Possible conflict** pauses automatic recall of disputed records and identical copies for the same audience. Expand originals to edit or archive outdated notes. Choose **Keep both** for a false alarm. The system preserves all originals.
- **Review evidence** comes from subsequent independently reviewed tasks. Workers can use a summary while reviewers check the originals available to them. Matching evidence from a first-pass acceptance supports the summary. A return or pause with matching evidence suspends it and restores eligible originals. Inspect the review, ungroup and consolidate again as needed. Evidence for a single delivery cannot establish that a rule applies universally.

**Judgment feedback** helps a member learn when a memory was misapplied. Enable semantic recall and background inference, with memory writes set to suggestions or automatic.

- Open the sources line below a reply and choose **Report misuse**. **Undo report** immediately retracts that report alone. A single report or return excludes the record on matching requests for 24 hours, then prompts verification. A different phrasing only prompts verification. DMs, room chat, background work and independent review use separate judgments.
- **Judgment feedback** groups outcomes by member and request. Repeated identical verdicts by one reviewer count once for the same version and request. Reuse based on feedback requires support from at least two distinct reviewers and no contradictory evidence. Legacy votes without reviewer attribution remain visible but cannot establish independent support.
- **Conflicting judgments** indicate support and opposing feedback for the same request. Cete withholds the disputed record and looks to current material, referenced tasks, dependencies or a fresh answer. Two distinct returns also keep the record withheld until evidence expires, the record changes or feedback is reset. Feedback alone cannot rewrite the original.
- A review counts when the independent reviewer clearly supports or challenges a delivery and the evidence points to one record. Reviewers do not inherit worker feedback. Global preferences, portable agent memories and consolidated summaries are excluded from this learning.
- When a background question is linked to a single missing source, you can choose **For identical tasks without evidence, report the gap without asking again**. It is off by default. This applies only to that member and task in the current conversation. Your reply does not become the next answer. Changed inputs may require fresh clarification.
- **Judgment feedback** in the Memory page aggregates up to 32 recent events over 30 days for the current version. **Reset feedback** clears the feedback of all members for that version while preserving the original and review history. Editing, archiving or deleting invalidates prior feedback.
- The running process can reuse valid classifications and nonempty semantic matches for identical inputs and visible candidates for up to ten minutes. The cache stores fingerprints, candidate indices and labels only. Resetting feedback leaves chat and task history intact.

The sources line below a reply lists the memories it used. **Details** on the Memory page shows the default guidance. Each turn also considers whether the question concerns the past or present and what new evidence is available.

- **Can use directly** covers applicable agreements, corroborated practices and historical records for a retrospective query. Current instructions and answers take precedence.
- **Verify first** applies to exceptions, excerpts and observations that cannot establish current conditions. Read-only inspections use visible originals for summaries without independent support. Reviewers always check originals within their own scope.
- **Needs your input** flags a possible gap. A chat can ask directly. A background task that supports questions can pause for your answer. Only essential gaps without other evidence warrant a question. Read-only tasks and tasks without permission to ask should report the gap. Check the task panel for actual pending questions.

With semantic recall and background models enabled, a turn with facts or summaries may use one additional metered model call to judge applicability. Timeouts, disabled models and invalid output leave verification guidance in place. Excluded records have no preview and automatic recall does not renew them. Judgments are fallible. Check sources before important decisions.

**Consolidate memories** appears under **⋯** at the top of the Memory page when at least two eligible notes share an audience. Select 2–6 shared notes in one room, private notes for one agent, or lessons for one member in one room. Use active, unpinned notes without pending changes. Global preferences and portable agent memories stay separate.

- Write one line or select **Generate draft** to send the selected text to the configured background model. Check applicability, quantities, restrictions and negations before selecting **Confirm summary**. Resolve conflicting actions for the same condition first. Cete attaches structured exceptions verbatim.
- When all sources are visible retrieval candidates, the summary and exceptions share one slot. A partial match uses the original notes. If the complete rule exceeds the remaining budget, it is skipped. Summaries neither add review credit nor renew the originals.
- Expand a summary to inspect sources and revisions. **Ungroup** keeps the originals. Editing, pinning, archiving or deleting any source ungroups the notes. Expiration or a pending change suspends the summary.
- Automatic recall gives identical text with the same audience one slot and lowers the priority of similar passages. Explicit search still returns individual records.

**Defaults and exceptions** belong to one lesson. Edit the lesson and select **Add exception**. Enter the condition and the alternative action. A lesson supports up to six exceptions. Edit the existing row to change an action under the same condition. Removing an exception leaves the default intact. Revision history can reopen a complete version in the editor.

When a correction or review specifies a lasting exception, Cete can propose a change that preserves the original rule. Check the subject, conditions, negation and action before approving. Dismissing a proposal restores the original lesson. One-off instructions should stay temporary. The model interprets conditions by meaning, so clarify ambiguous cases. A worker's task lessons stay limited to that worker in the original room.

**Supporting reviews** count later tasks where the worker loaded this version in full, a different member accepted the first submission, and a specific detail appeared in the lesson, delivery and review. Loading alone, generic approvals and rework do not count. Each task counts once, up to the latest 32 per version. A textual match cannot establish that the rule is correct.

Support raises the priority of relevant lessons within their existing scope. Each observation loses half its weight every 60 days. Turning off agent memory leaves shared room rules available. Editing the text, archiving or reactivating an expired lesson clears old support. Opening an earlier version for editing only changes the record when you save it.

Open **Memory → Filter → Lessons** to see rules learned from corrections, returned work and accepted revisions. **⋯ → Details → View source** expands the task and review timeline. If the original task is deleted, you can still edit, archive or delete its lessons. Check the room, agent and visibility before approving a suggestion.

- Corrections to shared rules in a room stay in that room. Corrections in DMs stay in the agent’s DMs. Manual mode and disabled background extraction prevent automatic learning.
- Corrections to a room task, reviewer feedback and lessons from revisions apply only to the original worker in that room. Disabling agent memory for the room prevents these task lessons from being extracted or recalled.
- Lessons from user corrections, failed reviews and accepted revisions require approval even in auto mode. The agent memory save tool also proposes suggestions on correction turns and in background tasks. Check the source and confirm or dismiss. Manual mode is unchanged. Extraction runs in the background, so an immediate follow-up may start before a lesson is ready.
- Lessons remind agents what to check. Current user requests take priority and reviewers still need evidence from this delivery. Review suggestions for lasting relevance before accepting.

### 5. Turn a release check into a skill

Create a skill or import a `SKILL.md` file under **More → Skills**. Describe acceptance criteria, risks and rollback steps. Bind it in the agent’s settings and type `/` in chat to select it. Return to Skills to edit the workflow.

<details>
<summary>Inspect the slash menu and the release check skill</summary>

<img src="screenshots/en/skills.gif" alt="Inspect the slash menu and the release check skill" width="940">

[View still](screenshots/en/skills.png)
</details>

### 6. Resolve blockers in Inbox

Open **Inbox** to inspect a proposed file change before granting permission. For a waiting task, choose a suggested response or write your own.

<details>
<summary>Review a file request and a question about retries in Inbox</summary>

<img src="screenshots/en/task-inbox.gif" alt="Review a file request and a question about retries in Inbox" width="940">

[View still](screenshots/en/task-inbox.png)
</details>

The **collaboration mode** at the top of the room controls who replies and how members collaborate. Send normally to use that setting. For a single message, open **This message** in the composer. Choose **Parallel** to start mentioned members together or **Sequence** to start each member after the preceding member succeeds. For sequential work, put the mentions first, e.g. `@Dev @QA Fix and verify the login flow`. **Coordinator for this message** asks the first member to coordinate and summarize. Click the tag to cancel the override. It also clears after submission.

### Assignment and review

<details>
<summary>Assign the worker, reviewer and retry limit</summary>

<img src="screenshots/en/delivery-review.gif" alt="Assign the worker, reviewer and retry limit" width="940">

[View still](screenshots/en/delivery-review.png)
</details>

Type `@name` and a task, then select **Add reviewer**. Cancel the arrangement to restore an unedited draft. After approval, click a filename for a read-only preview of UTF-8 text up to 256 KiB or PNG, JPEG, GIF and WebP images up to 4 MiB. Only files matching the reviewed fingerprint are shown. Suspected credentials are masked. Press Esc to close.

For independent review, choose **This message → Review delivery** in a room and type `@Writer @Editor List three launch milestones with dates and owners`. Check the agents above your draft. Click the retry tag to cycle between 0 and 3 revisions. The default is one. This applies to just this message.

- Both members share one background task. The reviewer cannot run commands, write files or delegate. Choose a DSH Agent with read access to check workspace files. Chat and custom models can only check the supplied content. Reviews and revisions use additional model calls.
- The room receives the approved result. Open **Inbox → Tasks → View result** for submission previews, feedback, evidence and the approved text download. The archive excludes workspace files. Model judgments can be wrong. The worker runs the tests and the reviewer checks the evidence read-only.
- Each reviewer handles one review at a time. Queued tasks show **Waiting for review planning** or **Submitted, awaiting review**. The worker can take other work. Review starts automatically when the reviewer is free. Waiting consumes no revisions and does not repeat commands. SQLite temporarily holds the submission and receipts. Cete rechecks declared files before and after review. Command-only receipts cover the run at submission time.
- Pause, resume or cancel queued work. Additional instructions invalidate the old submission and return it to the worker. Queued work survives restart. Interrupted read-only reviews can retry after the lease expires. Exhausted revisions, changed files or invalid verdicts pause the task. Check the inbox and workspace before resuming. Previous file changes are not rolled back.

Common Chinese requests such as `@开发 修复登录，做完让 @测试 验收，最多返工两次。` offer a local suggestion. Click it to preview the assignment before sending. Suggestions make no model calls. Pressing Enter without accepting sends a normal message. Expand **View review history** on the final room reply, or filter **Tasks** by **Review delivery**.

For new room review assignments, expand **Original request** in **View review history** to compare the initial message text with the review notes. If the message is deleted, reopening the history shows that it is unavailable. Older tasks without a linked message omit this section.

Select **Try an example** to fill an editable draft with two room members. You decide when to send it.

**Answer a background task**

When a fact or decision blocks work, a tool-enabled DSH Chat or native Agent worker can call `cete_ask_user`. For example, “Should repeat purchases count orders or payments?” The task shows **Awaiting your answer**. Dependent tasks wait while unrelated work continues.

Click a choice above the conversation composer, in **Room tasks**, Tasks or the Inbox. You can also enter a custom answer and select **Answer and resume**. A new turn resumes the original task with its review plan and revision history. Questions and answers stay in the task timeline and go to the worker and reviewer. Keep credentials out of your answers. Questions survive refreshes and restarts, and accept only one answer each.

Read-only inspections, reviewers, custom endpoints and agents that deny this tool cannot ask this way. Ordinary chat and question marks in text do not suspend work. Answers grant no tool permissions.

**Review checklist**

Choose **Review delivery**, mention two members and click **Add review item**. Put each requirement on its own line.

```text
@Analyst @Reviewer Compare repeat purchase rates across two months
Review item: Use the same definition in both months
Review item: Include numerators, denominators and recalculated rates
```

Use up to 12 distinct items, 256 characters per item and 3,000 in total. The task keeps the checklist. The reviewer supplies evidence and a verdict of met, unmet or unverified for each item. Missing items, duplicate IDs or conflicting decisions trigger one read-only retry and then pause. Valid returns use the existing revision budget. If you omit the checklist, pre-work planning in an existing project can propose one. Tasks without items keep the overall review. Check model judgments against the separate file and command records.

**Room panel and tasks that need you**

- **Overview** keeps room tasks, notes, workspace and members together. **Flow** groups recent background tasks by assignment. Solid lines show prerequisites and dashed lines show delegation. Select a node to see its history, answer questions, add instructions, pause or resume.
- **Results** lists submissions awaiting review and completed background work. Expand an entry to see each review and the final text, download the text, locate the room message or inspect the workflow. A file preview still requires the reviewed fingerprint. Unpublished submissions cannot be downloaded. Earlier results load in batches of 30.
- When a background task in a room waits for you, it appears under **Needs you** at the top of the **Inbox**, and the room shows the reason in the sidebar. This covers questions, members who left, unexpected pauses and planning or review queues of 30 minutes or more. Answer a question right there, or select **View task** to open its node in the room. The blocked count covers direct dependents only. The entry disappears once it is resolved. The check runs locally, makes no model calls and never changes a task.

**Track a delivery**

- Open **Room panel → Room tasks**. Running tasks appear ahead of work waiting on dependencies. Each active-task request returns up to 200 items. If the list is incomplete, the panel shows a notice.
- Expand a task to see the result, review history and controls. The task stays open as its status changes. Pending questions continue syncing. When only ordinary paused tasks remain, use **Refresh room tasks** to check for changes from another host.
- **Command passed** requires both approval and a matching successful command result. Expand the task to see the original command and `exit 0`. Open **Review details** for feedback, a submission summary and verification records.
- On narrow screens, the file preview temporarily covers the conversation. Press **Esc** to return to the file button.

**When a review pauses**

- A sandbox denial, a blocked child process or an unverifiable command result pauses the task without spending a revision. Cete follows the original job if the host moves it to the background. Inspect the job before rerunning it.
- A malformed verdict triggers one more read-only review, which may incur model charges. A second invalid verdict pauses the task. Check the environment before resuming. Send a new assignment to change the command.

**Plan checks for a project**

Use **Review delivery** in an existing project room, e.g. `@Dev @QA Support paragraphs in help text while keeping old behavior`. Without explicit checks, the reviewer inspects the workspace read-only before a native worker starts. Expand the task or receipt to see the saved plan. Rework and resume reuse it, and a changed workspace pauses delivery. Coverage is limited to selected files and tests. Missing regression coverage is marked. Empty managed workspaces and non-native workers keep the original review flow. DSH permissions and approvals still apply.

To **override the plan**, add separate lines such as `Deliverable file: src/login.ts` and/or `Check command: pnpm test` to the review request.

- List up to 64 paths relative to the primary room workspace, one per line, up to 64 MiB combined. Each regular file must be nonempty and unlinked. The check records size and SHA-256 without archiving file contents. Changes during review pause delivery. A hash alone proves neither correctness nor authorship.
- For cross-module changes, add a line such as `Project check: pnpm test:integration` using an existing regression command and declare at least one deliverable file. Each task accepts one local and one project check. Identical commands count once. Failed checks return the task to its owner within the retry limit. Every revision must pass all checks and independent review before dependent work starts. Foreground failures may include a redacted excerpt. Avoid sensitive output. Only listed files are fingerprinted. Coverage depends on the suite.
- Use repeatable commands only. A native DSH Agent must run each verbatim via bash or pwsh in the primary workspace. Cete never launches it independently. The host must report a successful exit in this attempt. Background jobs require a settlement event and a numeric exit code tied to the original invocation, session and command. Terminal output and model claims cannot certify success. Declared files must exist before the command and match at review. Missing proof triggers revision or pause.
- When no test command is available, check the scope in the plan. Resuming repeats execution and review. Dispatch a new request to add checks.

While a member is replying, paste a screenshot and press **Enter** to queue it. To start work with another member at the same time, begin your message with a mention such as `@QA Check the login flow` and click **Run in parallel**. Expand the background tasks above the composer to check progress or add instructions.

The host saves submissions and continues when the tab disconnects. Reopen the conversation to edit, remove or prioritize queued messages. Prioritizing leaves current work running. Busy native agents take turns across conversations. Check history before resending an interrupted message. Ordinary mentions start independent requests. Use **Steer** or include the task ID to update an existing task.

- Use `@Dev progress` for a status update or **Steer** on a task to add instructions.
- Cete agents sharing a data directory coordinate native DSH writes by file target. Patches claim all destinations before writing. Other files can proceed independently. This does not cover shell commands, external editors or separate data directories. A patch that has started writing has no automatic rollback.
- Select **Read-only review** in Tasks to limit a task to inspection tools in DSH. Shell commands, writes and delegation are blocked. Assign any fixes separately. Other processes can still change files.
- Hosts can register an independent check with `runtime.registerTaskVerifier(id, verify)` and pass `verifierId` to `dispatchAsyncTask`. Only acceptance releases dependencies and delivers completion notices. Rejection, exceptions, timeouts and unregistered verifiers pause the task. Ordinary tasks still complete on execution. Only tasks that pass a registered check display “Verification passed”.
- Hosts can generate criteria before dispatch and allow up to three automatic revisions for explicitly retryable issues. Revisions are off by default. Expand a task to inspect criteria, revision history and evidence. If the verifier supplied text artifacts, download the accepted version as JSON. Deleting a task removes its version. Archiving leaves the workspace untouched. See the [integration example](../evals/README.md).
- Task objectives and final results are stored in full in local SQLite. The task panel and Inbox load long text on demand and offer a plain-text download. DSH agents with tool access can read task instructions and upstream results using `cete_task_status` and continue at `nextOffset`. Page size does not limit model output.
- Background tasks checkpoint the last five tool names and statuses plus a redacted output excerpt after tool results and once per second when output changes. An expired host lease or a reported file version conflict pauses the task and triggers an Inbox notice. Check workspace changes and external actions before resuming. Checkpoints cannot roll back files or guarantee exactly-once effects.
- Use `@Dev pause` and `@Dev resume`. Resuming starts a new turn with the original task, additional instructions and existing workspace files. Dependent tasks keep waiting during a pause.
- Use `@Dev cancel` to stop the task and its waiting dependents. If a member has several tasks, specify the task ID shown in chat or use the controls on the task card.

<details>
<summary>Workspace, memory, and skill settings</summary>

| Setting | Where to find it | Scope |
| --- | --- | --- |
| Shared working directory | Room panel or room editor | Agents in the current room |
| Agent working directory | Agent page → Files and access | Direct messages with that agent |
| Room notes | Room panel or room editor | All members in the current room |
| Standing agent memory | Agent page → Memory | The selected agent, subject to room memory settings |
| Skill bindings | Agent page → Instructions | Always enabled, matched to the request, or manually invoked |

**Use one agent across projects**

1. Click the folder in the composer and choose **Open folder…**. Desktop opens the system picker. In DSH enter a path on the host. Opening a folder for the first time creates a project session for this agent or room. Existing conversations keep using the agent or room directory.
2. Switching projects resumes the latest unarchived session for that agent or room in the selected project. New conversations keep the current project. Filter by project in the sidebar. Removing a shortcut from the 24 recent paths leaves files and sessions intact. Choose **Managed workspace** for the Cete-managed directory.
3. To reference another repository in the same task, add it under **Extra** in a saved project session. The primary directory stays the same. Desktop treats additional folders as read-only.
4. The permission button changes the current session only. Desktop projects offer read-only access or confirmation before writes. DSH lists the presets available on the host. Chat mode has no file tools. Read-only agent restrictions still apply. New sessions and branches do not copy temporary permission increases.
5. Use **Project memory and conventions** to write up to 2,400 characters of build instructions, delivery conventions or other notes. Standard sessions share notes only within the same agent or room and primary directory. Clean sessions skip these notes. Existing user, agent and room memories retain their own scopes.

**Review files and undo changes**

Click a file link such as `reports/result.csv` in a reply to preview the current file in the side panel. CSV previews show up to 250 rows and 50 columns. The change card below a reply opens the recorded diff and both versions. Expand the card to see more than three files.

- Capture covers supported file tools in the primary directory. Each UTF-8 version is limited to 256 KiB, with up to 64 files and 4 MiB of content per turn. Shell commands, binaries, links, suspected secrets and changes that cannot be fully compared are excluded from undo.
- Confirm undo or reapply for one file at a time. Undoing a creation deletes the file. Refresh if the current content, permissions or path no longer match. Other repository files are left alone.
- Versions live in the local Cete data directory and are removed when the corresponding message is cleared. Desktop portable backups exclude project bindings, session permissions, project notes and file snapshots.

**Work across directories**

If your frontend and backend live in separate repositories, open **Room panel → Shared workspace** and select **Link directory** or **Change directory**. Set `~/work/frontend` as the primary directory and add `~/work/backend` as an additional directory. Save, then switch tabs to browse files. The agent still starts in the primary directory regardless of which tab you view. Leave the primary directory blank to have Cete create a managed workspace on the first Agent run.

- Add up to 10 directories, one absolute path or `~/` path per line. Use physical paths without symbolic links. If a saved directory becomes unavailable, the panel shows why. Correct the path before starting a new task that needs it.
- Rooms use their own primary and additional directories. They do not inherit members’ DM directories. Configure those separately under **Agent page → Files and access**.
- In workspace-write mode, Cete requests write access to additional directories for the current session on supported DSH hosts. On Windows, these additional grants apply only to file tools. Shell commands remain subject to DSH process sandbox and approval rules.

**Execution permissions**

On the agent page, open **Files and access** to select a DSH preset for each native Agent. Existing agents follow DSH by default. The page lists supported read-only, workspace-write and full-access presets. Auto review appears only when its integration is active. Full access allows changes outside the workspace without DSH approval. Auto review uses a full-access sandbox with plugin-mediated approvals. Tool restrictions still apply.

Changes affect new sessions for that agent, including DMs, room turns, consultations and background tasks. Members share the room directory but retain individual permissions. If a selected preset becomes unavailable, Cete blocks execution until the integration returns or you select another option.

- **After a host restart**, the workbench shows how long the previous delivery lease has left. If the original host renews it, the Stop control returns. If the lease expires, Cete leaves the interrupted message for review and automatically sends only messages that have yet to start.
- **Workspace permissions** reflect the DSH host OS. Windows may show a reminder for a non-system drive even when access works. Where supported, select **Switch to Auto** in the agent’s advanced settings and save to apply it. On macOS, check Files & Folders for the app launching DSH. On Linux, check directory access and read-only mounts. Auto cannot override OS permissions.
- **Shell startup failures** on Windows with `SetNamedSecurityInfoW (Win32 5)` indicate that DSH could not prepare directory permissions. File operations may still work. Expand the tool details to check the path. Select **Check permissions** and try **View only** for queries. For writes, check the Windows permissions of the workspace and temp folder, or use a managed workspace. In rooms, open **Room workspace** to check the shared path. Cete never raises permissions or retries the operation automatically. Switching to a managed workspace does not move existing files.
- **Test worker launch failures** can sometimes be diagnosed with `node --test --test-isolation=none` if the project runs plain `node --test` and the installed Node version supports it. Preserve the original test arguments and report this run separately from the default multiprocess test.

</details>

## Architecture

Cete assembles context for each speaker. Memory brings in relevant information, skills supply reusable instructions, and Agent mode connects to DSH tools.

```mermaid
flowchart TD
    Entry["Cete Workbench<br/>Direct messages · Rooms · Tasks"]
    Routing["Collaboration<br/>Speaker selection · Handoffs · Private consultation"]
    Memory["Memory recall<br/>User · Role · Room"]
    Standing["Standing context<br/>Agent instructions · Room notes"]
    Skills["Skill selection<br/>Always enabled · Smart match · Manual invocation"]
    Context["Per-turn context"]
    Run["Chat or Agent execution"]
    Tools["DSH tools<br/>Workspace files · Commands · Approvals"]
    Replies["Conversation reply<br/>Loaded memories and skills"]
    Inbox["Background task result<br/>Task Center · Inbox"]
    Entry --> Routing --> Context
    Memory --> Context
    Standing --> Context
    Skills --> Context
    Context --> Run
    Run --> Replies
    Run -->|"Agent mode"| Tools
    Run -->|"Background task"| Inbox
```

## Collaboration modes

| Mode | When to use it |
| --- | --- |
| **Coordinator** | Give a request to the first member. They delegate through `cete_handoff` and synthesize the specialists’ replies. |
| **Smart collaboration** | Let Cete route your request based on intent, or use `@name` to select a teammate. Members can explicitly hand off the next public turn. |
| **Roundtable** | Ask members to discuss an issue over several rounds. They can use `[PASS]` when they have nothing to add. |
| **Single round** | Get one reply from each selected member in order. |

### Mention several members

| What you write | Who replies |
| --- | --- |
| `@A and @B compare both options` | A and B reply at the same time, without seeing each other's answer. |
| `@A fix login, @B write the docs` | A and B reply at the same time, each with their own part. |
| `@A draft it, then @B review it` | A replies first. B reads the result, then replies. |
| `@A review what @B wrote` | Only A replies. |

Before you send, a line above the message box shows who will reply and whether they reply together. Use the button next to it to switch. This works the same way in all four modes. A roundtable first collects independent views at the same time, then discusses them in turn. Members who reply together cannot message or hand off to each other, and take turns running commands in a shared folder.

Teammates can consult each other with `cete_dm`. The current task can use the result. Write `@name` in a message to link to a teammate’s chat. Matching words in prose, filenames and code examples stay as written.

The workbench supports text and image attachments, queue and handoff status, expandable reasoning and tool steps, cancellation, long-context compaction, and per-turn timeouts from 10 to 1800 seconds. A failed or interrupted speaker can resume without restarting completed speakers. Image input requires a compatible model.

An agent's **Messages** and **Room activity** tabs show its direct messages and contributions across rooms. Select an activity item to return to the original room.

## Day-to-day use

Under **Settings → Appearance**, turn on **Expand execution details and usage by default** to see tools above replies and the model, duration and available token counts below them. This browser remembers your preference for chats and rooms. You can still toggle individual replies.

A line above each reply says what it did. While the agent works, it shows the current action, the step and the time. Afterwards it shows the total time. Select the line to see the thinking and every step, then select a step for its arguments and result. Scrolling up in the list pauses automatic scrolling, and scrolling back to the end resumes it.

Select the model name in the message box to change the model of the current agent. All of its sessions use the new model, and other agents are not affected. Models are grouped by provider, with search when the list is long. The wave icon next to it sets the reasoning effort for the current session only. New sessions start from **Default reasoning effort** in the agent's settings, and **Use the default** returns to it.

Mermaid diagrams in replies are drawn in place. Select one to enlarge it, or point at it and use the button in its corner to view the source. Math works with `$…$`, `$$…$$`, `\(…\)` and `\[…\]`. If a diagram or formula is invalid, you see the original text.

Select a passage in a reply, choose **Quote and ask**, and write your question. Each quote holds up to 1,000 characters, and one message can carry up to 5 quotes. To quote the whole message, use **Reply / Quote** below it.

**Context** below the message box shows how much room the last model input took. In a longer conversation, select **Summarize earlier messages** in its card. The original messages remain available.

- **History search.** Search saved direct messages and room messages, preview matches in context, and jump to a conversation.
- **Scheduled tasks.** Send a prompt to an agent or room on a minute interval or standard five-field cron expression such as `0 9 * * *`. Cete runs up to four tasks concurrently. Missed runs coalesce into one when the host comes back online. Run records identify partial completion and failed speakers.
- **Host tools.** View globally registered DSH tools. Configure external plugins and MCP apps in DSH. Availability in a turn depends on the session's permissions and approvals.

## Usage and budgets

Select your profile at the bottom left and open **Usage and budgets**. New calls are tracked locally in SQLite after upgrading. UTC ranges include today, this week (starting Monday), this month and all time. Compare the top 100 models, agents, rooms, tasks, chains or purposes and the last 30 active days. These views overlap.

- Flash and V4 Pro estimates use [DeepSeek API pricing](https://api-docs.deepseek.com/quick_start/pricing) as of 2026-12-14, including UTC weekday peak rates without holiday adjustments or discounts. Cache writes use the uncached input rate. Set USD per million tokens by `provider/model`. Custom endpoints sharing a model name share rates. Changes apply only to future calls.
- Set daily, monthly or per-task spending limits globally or for an agent or room. Inbox alerts fire at 80% and 100%. Optional blocking checks recorded costs before new Chat requests and Agent turns. Concurrent calls, steps in active Agent turns and unpriced calls can exceed a limit.
- Costs exclude records missing prices or complete usage. An asterisk marks partial estimates. Internal retries and unreported work may be missing. Check provider invoices for actual charges.

## Tool interface

| DSH tools | Purpose |
| --- | --- |
| `cete_status`, `cete_bot_list` | Inspect runtime status, models, agents, and rooms |
| `cete_bot_manage`, `cete_history` | Manage agents and rooms, and read recent messages |
| `cete_ask`, `cete_ask_team` | Ask a single agent, a room, or multiple agents. Background execution is available with DSH jobs. |
| `cete_attachment_upload`, `cete_attachment_download` | Save attachments, inspect metadata, and preview text |

When creating or updating an agent or room with `cete_bot_manage`, set `cwd` to the primary directory and pass an array of paths such as `["~/work/backend", "~/work/docs"]` in `extraCwds`. On update, omit `extraCwds` to keep the current list or pass `[]` to clear it.

## Data and development

In the trial, Atlas selects verified and authorized quotes for Chinese DMs in the current session. Conventional recall excludes those quotes. [Architecture and trial limits (Chinese)](atlas-value.md) · [Offline replay](../evals/atlas.md)

The workbench calls the host-side Cete Runtime through `/api/cete/*` and receives run events over SSE. A shared context builder loads memory and skills for direct messages, rooms, and scheduled runs. SQLite FTS5 supports scoped memory retrieval. The task service manages background delegation, and the scheduler manages recurring runs.

Cete stores conversations, agents, skills, room notes, attachments, and managed workspaces on the host under `$DSH_HOME/cete` by default. Back up this directory and any separately bound local directories. Chat sends requests to the selected OpenAI-compatible endpoint when one is configured. Agent uses the host's model and tools.

When changing a custom endpoint, enter the API key for the new service. Host administrators can set `CETE_MODEL_ENV_BINDINGS` to map permitted environment variable names to service URLs, for example `{"MY_PROVIDER_API_KEY":"https://provider.example/v1"}`. Enter the variable name under **Instructions** on the agent page. Cete reads it only when the configured URL matches. Use the final endpoint URL because custom requests reject redirects.

Development requires Node.js 22+ and pnpm. Use a disposable DSH Web environment for development and browser tests.

```bash
pnpm install --frozen-lockfile
pnpm run verify
pnpm run test:long
dsh plugin --profile web add "link:$(pwd)"
dsh web
```

Install Chromium with `pnpm exec playwright install chromium`. Then run `CETE_WEB_URL="..." pnpm run test:browser` with the URL printed by the disposable Web host.

Run the Butler wizard separately with `CETE_WEB_URL="..." node test/browser/wizard.mjs`. The [live model evaluations](../evals/README.md) make paid API calls and are separate from `pnpm run verify`.

Released under the [MIT License](../LICENSE).
