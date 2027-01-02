# Cete user guide

[Home](../README.md) · [简体中文](guide.md) · [Changelog](../CHANGELOG.md#english)

> See [Desktop setup](../apps/desktop/README.md#start) for the Windows beta installer and source builds. For the DeepSeek Harness plugin, see the [guide on the `dsh-plugin` branch](https://github.com/ZzimaR/cete/blob/dsh-plugin/docs/guide.en.md#install).

[Get started](#get-started) · [Demos](#demos) · [Cete Coda](#cete-coda) · [Review](#assignment-and-review) · [Usage](#usage-and-budgets)

## Quick start

See [Desktop setup](../apps/desktop/README.md#start) to run it from source. Open Settings from your avatar and add a provider under Models. Use the plus beside Agents to create an agent, or pick one from Crew Dock. Open a chat, select a project folder and ask the agent to read a file. Check permissions and the response before requesting changes. Use the plus beside Rooms to choose people for a group chat.

## Get started

![Butler and model setup on a fresh profile](screenshots/en/butler-home.png)

A fresh profile starts with **Cete Butler**. Connect a model when asked, then type your goal or choose a task. Examples fill in a draft and wait for you to send it. You can explore without a key. If a key is missing when you send, the setup prompt keeps your draft.

- **Open a project** asks for a folder and starts a read-only session with Orca. Canceling the picker leaves the roster unchanged.
- **Turn notes into key points and action items** opens a fresh session with Lumi. Paste your material or attach a file.
- **Watch two agents write a notice together** opens the review room with a draft for Lumi to write and Moby to review. Edit the request before sending.

Every empty session offers a few starter prompts like these, chosen for the agent or room. Select **Show others** for more or **Hide these** to put them away. Bring them back under **Settings → Input & notifications**.

**Crew Dock** opens on the agents you have, with their state and last work. Select one to open its page. Find new ones under **Hire** and **Team templates**. Every entry previews first: what it does, what it can touch and which agents it adds. Nothing is created until you select **Add** or **Create room**. Existing agents retain their settings. Upgrades keep the current roster and history. On a new profile, scripts targeting sample names or IDs must first add the relevant template. Adding the council template also creates any missing members among Moby, Orca and Lumi.

1. Ask **Cete Butler** to set up a room or start from blank in **Crew Dock**.
2. Choose **Chat** for analysis and writing, or **Agent** for work that needs tools or workspace files.
3. Open a direct message from **Agents** or a shared workspace from **Rooms** in the sidebar. Sessions appear directly underneath. Click **New session** to choose a working folder or **Start from scratch**. You can type right away to keep using the current folder. In rooms, use `@name` to choose the first teammate or let Cete route the request.

Settings, the light and dark switch and the guide are in the profile menu at the bottom left. `Ctrl+,` opens Settings directly. **Usage and budgets** in that menu opens the section of the same name in Settings. Under **Settings → Appearance**, **Theme** offers **Sea mist** (default) and **Warm white**, and **Mode** sets light or dark.

To change the interface language, open **Settings → General → Language & region**. Choose **English**, **简体中文** or **Match system**. Agents follow the language of your request.

Open **More → [Customize sidebar](screenshots/en/sidebar-warm.png)** to reorder or hide shortcuts. Hidden shortcuts stay available under **More**.

Select your profile at the bottom left and open **Guide** to try parallel work, handoffs and reviews, or jump to workspace settings, memory, skills and schedules. Examples use your room’s teammates and fill in a draft. You choose when to send it. Your own avatar, which can be an uploaded photo, and nickname are in the same menu and stay on this device.

### Choose agents and teams

In **Team templates**, pick a team by the kind of work you do. Use **Software development** for features, regressions and fixes. The lead assigns work, the tester reproduces issues, the developer implements changes and the reviewer checks them independently. For a smaller team, remove members before creating the room. Searching for **Fix and verify** or **Regression team** finds the same team.

Use **Research Studio** to check sources or **Data Analysis Studio** to clean tables and verify metrics. Both offer a sample draft you can edit before sending. Existing rooms keep their members and responsibilities.

![Team templates in Crew Dock](screenshots/en/templates.png)

Open **Crew Dock** and choose **Hire** or **Team templates**. Describe what you need to generate a draft with the default model, or use a built-in template offline. For a team template, add or remove members, choose the lead and edit each role before saving everything together. Cete opens the new conversation. For an existing agent, preview a role template under **Instructions** on its page. You can undo a replacement before saving.

Every agent has its own page. Hover over it in the sidebar and select edit, or select it in Crew Dock. The page has five tabs:

- **Overview**: what it is doing, what needs you, the next scheduled run, recent work and changed files, and its rooms.
- **Memory**: standing notes and the lessons it has gathered.
- **Files and access**: run mode, permissions, folders and blocked tools.
- **Schedule**: its own scheduled tasks.
- **Instructions**: name, system prompt, model, skills, avatar and reply limits. The avatar can be a pixel creature, a letter or an uploaded photo. Choose **Upload photo**, then drag and zoom to pick the area. Room settings offer the same for rooms.

A save bar appears at the bottom after a change. Leaving with unsaved changes asks first.

For example, give an analyst ongoing responsibility for checking denominators and preserving raw data. Put quarterly aggregation in the room agreement. Specify the files, evidence and recipient in each assignment. Select **Read-only review** for background reviews that must prevent edits. This also disables shell commands and further delegation.

The agent page distinguishes changes to identically named files in different projects. It samples recent replies and lists up to five files. If a source is unavailable, you can still inspect the rest and retry.

### Create a studio room

In **Crew Dock → Team templates → Data & research**, choose **Research Studio** or **Data Analysis Studio**, review the members and click **Create room**. Start in the managed workspace or use the folder button below the message box to open an existing project. Send a question or task in chat when ready. You can use the same team across projects and sessions. Creating the room does not call a model.

Open **Room panel** at the top right to edit the room. Expand **Shared folders** to check the current session path. A folder switch takes effect immediately and opens a new session if the current one is saved. Room defaults apply to sessions without their own folder.

Under **Member models**, choose a model. Where supported, click the effort level beside it, then drag the wave slider or select a level. You can keep **Use agent model** and change only the effort. The **Use the default** arrow beside the level resets just the effort. Click **Save**. This choice applies across sessions in this room. Direct chats, other rooms, memory and permissions stay unchanged. Choosing a different model clears the previous effort override. Legacy custom endpoints remain under agent control. The **Side panel** icon beside Room panel opens Overview, Files, Tasks and Results.

![Working folder and member models in Room panel](screenshots/en/room-settings.png)

#### Optional guided reports

For a report with reviews at each stage, choose **Set up a separate guided report…** at the bottom of the template preview. Supply the question and materials there. **Create and start** adds a separate room with chat-only members and immediately sends work to your default model. Use material you can share with that provider.

- **Research Studio** accepts abstracts, excerpts and selected PDF pages. Give each source a distinct title. Use PDFs with selectable text and list up to eight page numbers per file. Five members work through eight stages, including screening, evidence extraction and peer review. The limit is 20 turns.
- **Data Analysis Studio** accepts CSV or XLSX. Use a header row and replace formulas with values. Enter the exact column names. For example, paste the table below, use `Shop` as the label and `Orders` as the value, then ask for the mean and range. Expect 12 and 6. Three members work through five stages with a limit of 14 turns.

```csv
Shop,Orders
East,9
North,15
West,12
```

Each stage has an author and a different reviewer. Both work read-only. Reviews and retries count toward the turn limit. The limit does not cap tokens or charges.

Select **Pause** in the room’s report progress bar, add instructions for the remaining steps and select **Resume**. Accepted steps stay intact. Pause, resume and cancel apply to the whole report. The task list lets you inspect individual steps. Cancellation is permanent. When the report is ready, select **Download ZIP** and compare its citations and calculations against the originals. Keep each stage’s work and review records until you download the archive. See [Studio reports and delivery](studios.en.md).

### Test a claim or play a deduction game

Choose **Crew Dock → Team templates → Logic challenge**. Select the sample draft, add the team and send it. The proposer offers one possibility, the skeptic tests a counterexample, and the judge explains what would settle the question. With one coin and an empty box A, both B and C are possible. Checking one of those two boxes settles it.

For two independent first opinions, mention the two members together, then the judge. Check the reply order above the input before sending. Use the names actually shown in the room.

> @Proposer and @Skeptic independently assess whether these observations establish causation, then @Judge compare their explanations. Last week 30 of 50 people finished the task. This week 40 of 50 finished after a redesign and an extra training session. What would you measure next?

## Demos

These recordings show the web interface of v0.3.2. Some controls have moved in the desktop app. Follow the written steps below for assignment and review. The conversations, files, approvals and tasks are samples in an isolated profile. The opening demo streams scripted replies from a local model fixture. Its test results illustrate the workflow.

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

### 3. Ask for a launch recommendation

Ask two members for independent checks and a third for a decision. For example, send `@Dev and @QA check the rollout scope and retry behavior, then @Lead recommend whether to expand access.` Check the order above the composer before sending.

When the lead delegates work, expand the submissions line to read individual results. Select the lead’s report to [read it in the side panel](delivery.en.md#read-the-teams-answer) or choose **Expand in chat**.

### 4. Check which memories reached a reply

Open the sources line below a reply to inspect a saved travel budget preference. Open **More → Memory** to check its scope. This English example uses standard recall.

<details>
<summary>Inspect the travel preference and open Memory</summary>

<img src="screenshots/en/memory.gif" alt="Inspect the travel preference and open Memory" width="940">

[View still](screenshots/en/memory.png)
</details>

- **User memory** holds preferences across conversations, such as putting essential information in on-screen captions.
- **Agent memory** holds experience tied to one specialist.
- **Room memory** holds decisions scoped to a room. For instructions every member should see on each turn, use **Room Notes** under **Side panel → Overview**.

To keep something from a message, choose **Save as memory** below it. Edit an agent's standing instructions under **Memory** on its page.

[Everything about memory](memory.en.md): scopes, expiry, lessons, summaries and feedback.

#### Cete Coda

Open **More → Memory → ⋯ → Memory settings**. New installations enable **Recall on this device**. Cete Coda finds Chinese and English names, keywords and codes on this device without extra setup. Upgrades keep your saving and background model settings. Ordinary statements need no special wording. **Searchable in this chat** means you can ask about them here. To save a separate note, try “Remember my lighthouse reference LW994.” Look for **Saved to memory** below the chat. You can edit, archive or delete the entry in Memory.

[View original messages, correct or withdraw a statement](memory.en.md#cete-coda)

After an independent review passes and the result is posted to the room, open another session in the same room and project. Ask another member “What was the last reviewed delivery? Include the task ID.” Expand the sources below the reply to check the task ID and date. If the result is out of date, send `Forget task-…` with the actual ID. See [Revisit reviewed work](memory.en.md#revisit-reviewed-work).

### 5. Turn a release check into a skill

Create a skill or import a `SKILL.md` file under **More → Skills**. Describe acceptance criteria, risks and rollback steps. Bind it in the agent’s settings and type `/` in chat to select it. Return to Skills to edit the workflow.

<details>
<summary>Inspect the slash menu and the release check skill</summary>

<img src="screenshots/en/skills.gif" alt="Inspect the slash menu and the release check skill" width="940">

[View still](screenshots/en/skills.png)
</details>

### 6. Resolve blockers in Tasks → Notifications

Open **Tasks → Notifications** to inspect a proposed file change before granting permission. For a waiting task, choose a suggested response or write your own.

<details>
<summary>Review a file request and a question about retries in Tasks → Notifications</summary>

<img src="screenshots/en/task-inbox.gif" alt="Review a file request and a question about retries in Tasks → Notifications" width="940">

[View still](screenshots/en/task-inbox.png)
</details>

### Assignment and review

To let the team divide the work, send the goal, constraints and delivery requirements directly in the room. One member may answer a simple question. To choose both the worker and reviewer, follow these steps.

<details>
<summary>Assign the worker, reviewer and retry limit</summary>

<img src="screenshots/en/delivery-review.gif" alt="Assign the worker, reviewer and retry limit" width="940">

[View still](screenshots/en/delivery-review.png)
</details>

1. In a room, choose **+ Message tools → Review delivery**, or write `@name` and a task and select **Add reviewer**.
2. Say what you need, e.g. `@Writer @Editor List three launch milestones with dates and owners`. The first member does the work. The second reviews it read-only and cannot edit files or run commands.
3. Click the retry tag to allow 0 to 3 revisions. The default is one. Check the assignment above your draft, then send.
4. The room receives the approved result. Open **Tasks** and select **View result** on the task for every version and the review evidence.

Select **Try an example** to fill an editable draft with two room members. A reviewer can be wrong, so check the actual files and test results yourself.

To give specific members the same background task, select **+ Message tools → Choose members**. In a room with several members, the picker starts empty unless your draft begins with mentions. Those members are preselected. You can also choose **Select everyone**. In a room with one member, that member is preselected for background work.

| Arrangement | What happens |
| --- | --- |
| **Parallel** | Selected members receive the same task at once and deliver separate results |
| **Sequence** | Choose at least two members and use the arrows to order them. Each starts when the previous member succeeds |

Write the task, then choose **Start work** or **Use in draft** to keep editing. Select the arrangement tag below the message box to cancel it. The tag clears after sending.

Select **View workflow** in the assignment message or open **Side panel → Flow**. Solid arrows show dependencies and dashed arrows show delegation. Select a member to check progress, review feedback or a blocker. **More evidence needed** means the reviewer needs additional support for a claim. **Open question** marks a decision the team needs to make. After work ends, revisit the flow or open **Results** to check deliveries and reviews.

![The sidebar shows who edited retention.csv and the workflow shows who is waiting](screenshots/en/crew-workflow.png)

For one agent, open **Tasks** and select **New task** on the task list. Pick an agent and describe the task. Check **Read-only review** to limit it to inspection. Collapsing the form keeps the draft.

To control a regular background task in a room, mention the assignee followed by a slash command. Replace `@Dev` with the member’s name.

| Action | Message |
| --- | --- |
| Check progress | `@Dev /status` |
| Pause | `@Dev /pause` |
| Resume | `@Dev /resume` |
| Cancel the task and the tasks waiting on it | `@Dev /cancel` |
| Add instructions | `@Dev /steer task-123 Check refunds too` |

The first four commands accept an optional task ID from **Run details**. Include it if the same member has several tasks, for example `@Dev /pause task-123`. Always include the task ID and instructions after `/steer`. If a task shows **Awaiting your answer**, reply in **Tasks → Notifications** or above the message box.

[Everything about assignment and review](delivery.en.md): checklists, check commands, paused reviews, queueing and parallel work.

### Where to set things up

| Setting | Where to find it | Scope |
| --- | --- | --- |
| Shared working directory | Side panel → Overview or Room panel | Agents in the current room |
| Agent working directory | Agent page → Files and access | Direct messages with that agent |
| Room notes | Side panel → Overview or Room panel | All members in the current room |
| Standing agent memory | Agent page → Memory | The selected agent, subject to room memory settings |
| Skill bindings | Agent page → Instructions | Always enabled, matched to the request, or manually invoked |

[Everything about folders and permissions](workspace.en.md): several projects, undo, work across folders, execution permissions and common errors.

## Smart collaboration

Describe the task and Cete chooses who replies. To choose someone yourself, start with `@name`. If you want that person to delegate, say so in the request. A member can explicitly hand off the next reply. Mentioning a teammate in an answer does not start another turn.

All rooms use smart collaboration, including rooms created in earlier versions. They retain their members, conversations, models and room agreement. **Room panel → Members and collaboration → Advanced** lets you limit the number of replies and set the timeout for stalled work.

### Mention several members

| What you write | Who replies |
| --- | --- |
| `@A and @B compare both options` | A and B reply at the same time, without seeing each other's answer. |
| `@A fix login, @B write the docs` | A and B reply at the same time, each with their own part. |
| `@A draft it, then @B review it` | A replies first. B reads the result, then replies. |
| `@A review what @B wrote` | Only A replies. |

Before you send, a line above the message box shows who will reply and whether they reply together. Use the button next to it to switch. Members who reply together cannot message or hand off to each other, and take turns running commands in a shared folder.

Teammates can consult each other with `cete_dm`. The current task can use the result. Write `@name` in a message to link to a teammate’s chat. Matching words in prose, filenames and code examples stay as written.

The workbench supports text and image attachments, queue and handoff status, expandable reasoning and tool steps, cancellation, long-context compaction, and a no-progress timeout that stops a reply with nothing new for 10 to 1800 seconds. A failed or interrupted speaker can resume without restarting completed speakers. Image input requires a compatible model.

An agent's **Messages** and **Room activity** tabs show its direct messages and contributions across rooms. Select an activity item to return to the original room.

### Let an agent do the work (Desktop)

- **See a plan first.** In an Agent chat or room, select **+ Message tools → Plan mode** and describe the task. Agents can research and plan, but cannot change files, run commands or assign background work. Reply to revise the plan. When you are ready to proceed, select **Start on the plan** on the plan card. To choose members or assign a delivery review manually, first select the **Plan mode** tag below the message box to leave that mode.
- **Follow the steps.** In direct chats, select the current step above the message box to see the checklist. Steps are checked off as they finish. Review the list in the final reply. In rooms each list stays with its author.
- **Approve commands.** Use the shield to choose Read-only, Always ask, Auto-edit or Full access. The default is Auto-edit: changes in authorized folders happen directly, and you can review the diff after the reply. Reading files and commands that only look, such as `git status` and `git diff`, need no prompt. Before tests or a build you see the full command. Allow it for this session and the same kind of command no longer asks. Deleting and pushing ask every time. Change the default in **Settings → Agent defaults**. Commands are not sandboxed, so decline when unsure.
- **Background commands.** Ask it to start the development server in the background. It is shown above the message box, and **Stop** ends it.
- **File searches.** In Auto-edit, built-in tools answer common searches such as `rg -n login src`, `rg --files -g '*.ts'`, `grep -RIn login src` and `Select-String -Path app.ts -Pattern login` without a prompt. Searches stay inside authorized folders and skip protected files. Commands that launch other programs still need approval.
- **Web access.** Auto-edit allows built-in tools to search and read public pages directly. Read-only and Always ask require approval first.
- **Subagents.** When a task has independent parts, ask it to send several subagents. Each reply runs up to 3 at once by default. Choose 1–8 in Settings. Select the line above the reply to see progress and queued tasks. Stopping the reply cancels queued work.
- **Project rules.** Put build commands and code conventions in `AGENTS.md` at the project root. Agents read it every time.

See [Desktop setup](../apps/desktop/README.md#commands-web-access-and-subagents) for permissions and limits.

## Day-to-day use

**Preview a message.** Choose **Message tools → Format and preview** or press Ctrl + Shift + P (⌘ + Shift + P on Mac) in the composer. Use Ctrl / ⌘ with B, I or E for bold, italic or inline code. Close the preview to return to the draft with your selection intact. Enter inserts a line break in the editor.

Use the session menu to pin or mute. Rooms show unread reply counts and DMs show a dot. Check context usage below the message box.

**Import and desktop tools**  Open Settings → Data → Import chats. Select Codex or Claude Code, scan manually, pick chats and an agent, and confirm. Text is redacted for recognized secrets. Duplicate sessions are skipped. Load older entries as needed. Files over 32 MiB are skipped. Originals stay untouched and new chats use clean context and read-only permissions. In Message tools → Window screenshot, drag a region or attach the whole window. Remove it before sending if needed. Reorder, hide or reset top-left buttons in Appearance. Open the guide from your avatar for the handbook and shortcuts. Settings → About shows the version, checks for updates on request and takes feedback. Updates open a download page without installing. Review version and OS details before submitting a GitHub issue.

**Connect ChatGPT**  Install ChatGPT in Plugins → Marketplace. Installation recognizes existing account files. In Settings → Models → Add provider, choose ChatGPT, then Continue with ChatGPT. Authorize in your system browser, then choose a default model. You can cancel while Cete waits. Each account and workspace has its own grant. Your ChatGPT plan sets usage limits. Refresh the catalog or sign out from the same panel. Cete keeps the registration for future sign-ins. Secure system storage is required.

Select the model name in the message box to open the model list. Icons on the left switch providers, and the field above searches. Select a model to use it. Select the reasoning effort on its right to open a slider, or keep it pressed and drag to choose the model and the level together. Connecting or refreshing models reads the levels listed by the provider. If none are given, Cete checks the API and model against known levels. You can set the range manually for unknown models on compatible endpoints. When the list is long, star the models you use most to find them under **Starred**.

**Adjust a model**  In Settings → Models, choose a provider and select a model in its list. You can change its default reasoning effort, context limit, when earlier messages are summarized, display name, image input and price. Some ChatGPT models can also use fast mode by default. If the provider does not state the context size, or the model accepts a reasoning effort that is not offered, enter it here. A level chosen for an agent or session comes first. Pick the model for tidying memories and similar work under **Background learning model** on the same page.

When a ChatGPT model offers Fast mode, select the waves beside the model name and turn on **Fast mode**. It applies to the current session. Replies arrive sooner and use your plan faster. Select **Manage usage** to see and manage your limits in ChatGPT. If the plan or app reaches its limit, Cete pauses requests for that account. Refresh models when usage is available again.

**Plugin views**  Open an installed plugin and choose its page, panel or dialog. The panel keeps the settings alongside the plugin. Views close when you leave. Cete verifies downloads and can reopen installed packages offline. Uninstall removes the package and keeps model preferences.

**Plan limits on Windows**  Install ChatGPT or Antigravity under **Plugins → Marketplace**, then connect it under **Installed**. The limits then appear in the model list, under **Usage and budgets** and in the tray overview. Select a card for details or to disconnect. Cete checks usage through the signed-in official Codex app for Windows (default profile) or Antigravity CLI in its default location. While this page or the model list is open, limits refresh every minute. Each app gets a glass of water on the left of the model list. The water level and the number are the lowest percentage remaining. Hover or focus with Tab for every limit and its reset time. The water changes color when little is left, and an empty dashed glass means the information is unavailable. **Plans** under **Usage and budgets** has the full list. ChatGPT limits come from the account signed in to the local Codex app. Once ChatGPT is connected you can chat with its models. Antigravity offers its models through the local CLI. Disconnect or sign out of all accounts to uninstall a plan from its details page.

Open **More → Customize sidebar** to drag navigation items into order or move them with the up and down arrow keys. Turn off any item to move it into **More**, where you can still open it directly. **More** stays available when all items are hidden.

Open Plugins in the sidebar to see what is installed, browse the marketplace, and manage skills and MCP services. Settings → Plugins shows the same content. To connect a service, add it under MCP services, test it, choose tools and agents, then save and enable. Review the manifest before installing from a folder or the marketplace. See [Extensions](../apps/desktop/EXTENSIONS.md#english).

Use the plus beside your agents or rooms to start from scratch. Templates remain available in the recruitment dialog.

Use the panel button at the top right of a chat and choose what to open. Use **+** to add tabs. Each session remembers panel visibility, split size and the selected tab when you switch agents, rooms or sessions. After restart, open reports resume at the last paragraph you read and file previews return to Files. Start terminals and plugins manually.

- **Documents and files** reopen long reports and text previews where you left off. The file list remembers expanded folders and scroll position. Flow remembers the selected step.
- **Terminal** opens your own shell in the working folder of this session. Programs keep running while the panel is closed and end when you close the tab or quit Cete. After restarting, you can open a fresh shell in the original working folder without replaying commands. Agents can neither see nor use it.
- **Browser** opens web pages, or a project running on this computer such as `localhost:3000`. Ordinary words are searched for with Bing. Star one page per session to save its address and reading position. Choose **Reopen page** to resume. Addresses with credentials, queries or fragments cannot be saved.
- **Command log** shows the commands agents ran since startup with their output, and lets you stop running ones.

Open **Settings → Data & backup → Storage usage** to see how much space each category uses on this device. Hover over a segment or category to see its share. **Clear panel history** forgets positions, saved addresses and view choices across sessions. Chats, files and website data stay on this device.

![Example storage breakdown](screenshots/en/storage-usage.png)

Review compares a Git root with HEAD, including new files that Git does not ignore. Only readable UTF-8 text files up to 1 MB are compared, with up to 300 entries. Ask creates a read-only branch on first send. Switching tabs stops an active follow-up. Continue saved conversations from the session list.

**Sounds (Desktop).** Cete plays a sound when a reply finishes, fails or needs your approval. Under **Settings → Input & notifications** you can set the volume, turn it off, or also turn on system notifications.

**Organize Desktop sessions.** Right-click a sidebar session or focus it and press `Shift+F10`. Use the sort menu to filter pinned sessions, drafts or archives. Locate expands the selected group and offers to clear filters. Backups preserve mute settings. Muted sessions skip aggregate unread indicators and completion notifications. Approval requests still appear. Manual unread markers are local and clear when you revisit the latest message.

Hover over a message in a DM or room and choose **Branch from here**. Confirm to copy public text through that message. The original stays unchanged and files in the working folder remain shared. To pass work to another agent, choose **New session with handoff** in the More menu, select text and edit the draft before sending.

Duplicate branches at the last message or creates a fresh empty session. Choose Markdown or JSON for export. Reasoning and saved tool output previews are opt-in. Recognized secrets are hidden. Check the contents before sharing.

Under **Settings → Appearance**, turn on **Expand execution details and usage by default** to see tools above replies and the model, duration and available token counts below them. This browser remembers your preference for chats and rooms. You can still toggle individual replies.

A line above each reply says what it did. While the agent works, it shows the current action, the step and the time. Afterwards it shows the total time. Select the line to see the thinking and every step, then select a step for its arguments and result. Scrolling up in the list pauses automatic scrolling, and scrolling back to the end resumes it.

Select the model name in the message box to change the model of the current agent. All of its sessions use the new model, and other agents are not affected. Models are grouped by provider, with search when the list is long. The wave icon next to it sets the reasoning effort for the current session only. A model without that level uses the nearest one it has. New sessions start from **Default reasoning effort** in the agent's settings, and **Use the default** returns to it.

Mermaid diagrams in replies are drawn in place. Select one to enlarge it, or point at it and use the button in its corner to view the source. Math works with `$…$`, `$$…$$`, `\(…\)` and `\[…\]`. If a diagram or formula is invalid, you see the original text.

Select a passage in a reply, choose **Quote and ask**, and write your question. Each quote holds up to 1,000 characters, and one message can carry up to 5 quotes. To quote the whole message, use **Reply / Quote** below it.

**Context** below the message box shows how much room the last model input took. In a longer conversation, select **Summarize earlier messages** in its card. The original messages remain available.

- **History search.** Search saved direct messages and room messages, preview matches in context, and jump to a conversation.
- **Scheduled tasks.** In Tasks → Schedules, select **New schedule**, choose an agent or room and select the session. To run at the same local time each day, choose **Daily**. You can also set a minute interval or a five-field cron expression such as `0 9 * * 1-5`. Cete runs up to four tasks concurrently. Nothing runs while Cete is closed. Missed runs coalesce into one when you open it again. Run records identify partial completion and failed speakers.

## Usage and budgets

Open **Settings → Usage and budgets**. New calls are tracked locally in SQLite after upgrading. Local dates apply to budgets and to ranges including today, this week (starting Monday), this month and all time. Under **Past year**, a darker day used more. The bar chart colors the five most used models. Select a day there or in the bar chart for details, then select it again to restore the range. **Where it went** lists the top 100 models, sessions, agents, rooms, tasks, chains or purposes. Select a session to return to it. Older calls retain their UTC dates for totals and budgets and have no session attribution. These views overlap.

- Flash and V4 Pro estimates use [DeepSeek API pricing](https://api-docs.deepseek.com/quick_start/pricing) as of 2026-12-14, including UTC weekday peak rates without holiday adjustments or discounts. Cache writes use the uncached input rate. Set USD per million tokens by `provider/model`. Custom endpoints sharing a model name share rates. Changes apply only to future calls.
- Set daily, monthly or per-task spending limits globally or for an agent or room. Task notifications fire at 80% and 100%. Optional blocking checks recorded costs before new Chat requests and Agent turns. Concurrent calls, steps in active Agent turns and unpriced calls can exceed a limit.
- Costs exclude records missing prices or complete usage. An asterisk marks partial estimates. Unreported work may be missing. Check provider invoices for actual charges.

## Data and custom endpoints

**Before upgrading**, quit Cete completely and back up the entire data folder. Each session now stores its history in SQLite. The old 1,000-message retention limit is gone. Context limits still apply to what the model sees. The first write verifies and migrates the old history, preserving the original as `.json.pre-sqlite` until you delete a message from that session or clear it. Already discarded messages cannot be recovered this way. Avoid concurrent writes by old and new builds. Restore the pre-upgrade backup to downgrade. Deleting a message erases its text from the history file, but not from automatic snapshots or exported backups.

If a session shows “History unavailable”, preserve its files, check other sessions and recover from a known good backup. See [recovery](../apps/desktop/README.md#recovery) for snapshots, restarts and diagnostics.

Model calls retry up to five times when the network drops, the service is busy or throttled, or a reply breaks off halfway. Waits double from about 1 to 16 seconds, and the reply shows “Reconnecting 2/5”. Reconnecting rewrites that part of the reply and never repeats a tool that already ran. Stopping the run cancels the wait. Rejected keys, spent accounts and certificate errors are not retried.

A damaged memory or skills file is replaced with an empty one. A damaged session list is rebuilt from the chat history, and those sessions become read-only. The original stays in the `damaged` folder of the data directory. You can also get the content back from an automatic snapshot.

- **Where it is stored.** Conversations, agents, skills, attachments and room notes stay on your computer, under `%APPDATA%\Cete` on Windows. See [other systems](../apps/desktop/README.md#data-and-backups). Back up that whole folder, and separately any local folders you linked.
- **Who receives it.** Messages and the context for each turn go to the model service you chose for the agent.
- **After changing the address of a custom endpoint,** enter its API key again. Use the final address, because custom requests reject redirects.
- **Keys in environment variables.** Set `CETE_MODEL_ENV_BINDINGS` before starting Cete to bind permitted variable names to service URLs, for example `{"MY_PROVIDER_API_KEY":"https://provider.example/v1"}`. Then enter the variable name under **Instructions** on the agent page. Cete reads a variable only when the address matches.

To learn how Cete works or to contribute, see [Developing Cete](../CONTRIBUTING.en.md). Cete is released under the [Apache License, Version 2.0](../LICENSE).
