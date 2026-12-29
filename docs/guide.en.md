# Cete user guide

[Home](../README.md) · [简体中文](guide.md) · [Changelog](../CHANGELOG.md#english)

> The DSH plugin is the only officially released edition. DSH Desktop is a plugin host. The standalone Cete desktop app is planned for Windows and macOS and has no public release yet. Standalone desktop instructions below apply to development builds.

[Get started](#get-started) · [Demos](#demos) · [Atlas trial](#trying-atlas-quote-recall) · [Review](#assignment-and-review) · [Usage](#usage-and-budgets)

## Desktop quick start

Open Settings from your avatar and add a provider under Models. Use the plus beside Agents to create an agent, or pick one from Crew Dock. Open a chat, select a project folder and ask the agent to read a file. Check permissions and the response before requesting changes. Use the plus beside Rooms to choose people for a group chat.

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
pnpm run plugin:pack
version="$(node -p 'require("./packages/dsh-plugin/package.json").version')"
```

The build writes `dsh-cete-<version>.tgz` to the repository root. For Web, run `dsh plugin --profile web add "$(pwd)/dsh-cete-$version.tgz"` and restart the Web host. In Desktop, select the local package or enter its download URL in the app.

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
3. Open a direct message from **Agents** or a shared workspace from **Rooms** in the sidebar. Sessions are listed below, under their projects. In rooms, use `@name` to choose the first teammate or let Cete route the request.

Settings, the light and dark switch and the guide are in the profile menu at the bottom left. `Ctrl+,` opens Settings directly. **Usage and budgets** in that menu opens the section of the same name in Settings. Under **Settings → Appearance**, **Theme** offers **Sea mist** (default) and **Warm white**, and **Mode** sets light or dark.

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

For example, give an analyst ongoing responsibility for checking denominators and preserving raw data. Put quarterly aggregation in the room agreement. Specify the files, evidence and recipient in each assignment. Select **Read-only review** for background reviews that must prevent edits. This also disables shell commands and further delegation.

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

To keep something from a message, choose **Save as memory** below it. Edit an agent's standing instructions under **Memory** on its page.

[Everything about memory](memory.en.md): scopes, expiry, lessons, summaries and feedback.

#### Trying Atlas quote recall

Let an agent quote what you said earlier in Chinese direct chats. Open **More → Memory**, select **⋯ → Memory settings** at the top right, then choose **Remember automatically and quote me in Chinese direct chats (trial)**. The default is **Ask me first**. Switch back to stop the trial. The background model uses quota.

[Trial steps and limits](memory.en.md#trying-atlas-quote-recall)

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

### Assignment and review

<details>
<summary>Assign the worker, reviewer and retry limit</summary>

<img src="screenshots/en/delivery-review.gif" alt="Assign the worker, reviewer and retry limit" width="940">

[View still](screenshots/en/delivery-review.png)
</details>

1. In a room, choose **This message → Review delivery**, or write `@name` and a task and select **Add reviewer**.
2. Say what you need, e.g. `@Writer @Editor List three launch milestones with dates and owners`. The first member does the work. The second reviews it read-only and cannot edit files or run commands.
3. Click the retry tag to allow 0 to 3 revisions. The default is one. Check the assignment above your draft, then send.
4. The room receives the approved result. Open **Inbox → Tasks → View result** for every version and the review evidence.

Select **Try an example** to fill an editable draft with two room members. A reviewer can be wrong, so check the actual files and test results yourself.

The same menu has three arrangements without a review. Each applies to that message only.

| Arrangement | What happens |
| --- | --- |
| **Parallel** | The mentioned members start together |
| **Sequence** | Each member starts after the one before succeeds |
| **Coordinator for this message** | The first room member assigns the work and summarizes |

While a task runs, send `@Dev progress` for its status, `@Dev pause` to pause, `@Dev resume` to continue and `@Dev cancel` to stop it and the tasks waiting on it. If information is missing, the task shows **Awaiting your answer**. Reply in the Inbox or above the message box.

[Everything about assignment and review](delivery.en.md): checklists, check commands, paused reviews, queueing and parallel work.

### Where to set things up

| Setting | Where to find it | Scope |
| --- | --- | --- |
| Shared working directory | Room panel or room editor | Agents in the current room |
| Agent working directory | Agent page → Files and access | Direct messages with that agent |
| Room notes | Room panel or room editor | All members in the current room |
| Standing agent memory | Agent page → Memory | The selected agent, subject to room memory settings |
| Skill bindings | Agent page → Instructions | Always enabled, matched to the request, or manually invoked |

[Everything about folders and permissions](workspace.en.md): several projects, undo, work across folders, execution permissions and common errors.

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

The workbench supports text and image attachments, queue and handoff status, expandable reasoning and tool steps, cancellation, long-context compaction, and a no-progress timeout that stops a reply with nothing new for 10 to 1800 seconds. A failed or interrupted speaker can resume without restarting completed speakers. Image input requires a compatible model.

An agent's **Messages** and **Room activity** tabs show its direct messages and contributions across rooms. Select an activity item to return to the original room.

### Let an agent do the work (Desktop)

- **See a plan first.** Select **+** in the message box, turn on **Plan mode** and describe the task. The agent only looks things up and writes a plan, which appears as a card. Select **Start on the plan** when you agree, or reply to change it.
- **Follow the steps.** In direct chats, select the current step above the message box to see the checklist. Steps are checked off as they finish. Review the list in the final reply. In rooms each list stays with its author.
- **Approve commands.** Use the shield to choose Read-only, Always ask, Auto-edit or Full access. The default is Auto-edit: changes in authorized folders happen directly, and you can review the diff after the reply. Reading files and commands that only look, such as `git status` and `git diff`, need no prompt. Before tests or a build you see the full command. Allow it for this session and the same kind of command no longer asks. Deleting and pushing ask every time. Change the default in **Settings → Agent defaults**. Commands are not sandboxed, so decline when unsure.
- **Background commands.** Ask it to start the development server in the background. It is shown above the message box, and **Stop** ends it.
- **Web access.** Ask it to look something up online. By default it asks first, then searches, reads pages and gives its sources.
- **Subagents.** When a task has independent parts, ask it to send several subagents. Each reply runs up to 3 at once by default. Choose 1–8 in Settings. Select the line above the reply to see progress and queued tasks. Stopping the reply cancels queued work.
- **Project rules.** Put build commands and code conventions in `AGENTS.md` at the project root. Agents read it every time.

See [Desktop setup](../apps/desktop/README.md#commands-web-access-and-subagents) for permissions and limits.

## Day-to-day use

**Import and desktop tools**  Open Settings → Data → Import chats. Select Codex or Claude Code, scan manually, pick chats and an agent, and confirm. Text is redacted for recognized secrets. Duplicate sessions are skipped. Load older entries as needed. Files over 32 MiB are skipped. Originals stay untouched and new chats use clean context and read-only permissions. In Message tools → Window screenshot, drag a region or attach the whole window. Remove it before sending if needed. Reorder, hide or reset top-left buttons in Appearance. Open the guide from your avatar for the handbook and shortcuts. Settings → About shows the version, checks for updates on request and takes feedback. Updates open a download page without installing. Review version and OS details before submitting a GitHub issue.

**Connect ChatGPT**  In Settings → Models → Add provider, choose ChatGPT, then Continue with ChatGPT. Authorize in your system browser, then choose a default model. Each account and workspace has its own grant. Your ChatGPT plan sets usage limits. Refresh the catalog or sign out from the same panel. Cete keeps the registration for future sign-ins. Secure system storage is required.

Open Plugins in the sidebar to see what is installed, browse the marketplace, and manage skills and MCP services. Settings → Plugins shows the same content. To connect a service, add it under MCP services, test it, choose tools and agents, then save and enable. Review the manifest before installing from a folder or the marketplace. See [Extensions](../apps/desktop/EXTENSIONS.md#english).

Use the plus beside your agents or rooms to start from scratch. Templates remain available in the recruitment dialog.

Open the panel at the top right of a chat for files, changes from this turn and subtasks. On desktop, compare a Git root with HEAD, including new files that Git does not ignore. Only readable UTF-8 text files up to 1 MB are compared, with up to 300 entries. Terminal shows retained commands and output since startup and lets you stop running commands. Ask creates a read-only branch on first send. Switching tabs stops an active follow-up. Continue saved conversations from the session list.

**Sounds (Desktop).** Cete plays a sound when a reply finishes, fails or needs your approval. Under **Settings → Input & notifications** you can set the volume, turn it off, or also turn on system notifications.

**Organize Desktop sessions.** Right-click a sidebar session or focus it and press `Shift+F10`. Select multiple colors and name them within the session. Use the sort menu to filter by color. Locate expands the selected group and offers to clear filters. Backups preserve tags and mute. Muted sessions skip aggregate unread indicators and completion notifications. Approval requests still appear. Manual unread markers are local and clear when you revisit the latest message.

Duplicate branches at the last message or creates a fresh empty session. Choose Markdown or JSON for export. Reasoning and saved tool output previews are opt-in. Recognized secrets are hidden. Check the contents before sharing.

Under **Settings → Appearance**, turn on **Expand execution details and usage by default** to see tools above replies and the model, duration and available token counts below them. This browser remembers your preference for chats and rooms. You can still toggle individual replies.

A line above each reply says what it did. While the agent works, it shows the current action, the step and the time. Afterwards it shows the total time. Select the line to see the thinking and every step, then select a step for its arguments and result. Scrolling up in the list pauses automatic scrolling, and scrolling back to the end resumes it.

Select the model name in the message box to change the model of the current agent. All of its sessions use the new model, and other agents are not affected. Models are grouped by provider, with search when the list is long. The wave icon next to it sets the reasoning effort for the current session only. A model without that level uses the nearest one it has. New sessions start from **Default reasoning effort** in the agent's settings, and **Use the default** returns to it.

Mermaid diagrams in replies are drawn in place. Select one to enlarge it, or point at it and use the button in its corner to view the source. Math works with `$…$`, `$$…$$`, `\(…\)` and `\[…\]`. If a diagram or formula is invalid, you see the original text.

Select a passage in a reply, choose **Quote and ask**, and write your question. Each quote holds up to 1,000 characters, and one message can carry up to 5 quotes. To quote the whole message, use **Reply / Quote** below it.

**Context** below the message box shows how much room the last model input took. In a longer conversation, select **Summarize earlier messages** in its card. The original messages remain available.

- **History search.** Search saved direct messages and room messages, preview matches in context, and jump to a conversation.
- **Scheduled tasks.** Send a prompt to an agent or room on a minute interval or standard five-field cron expression such as `0 9 * * *`. Cete runs up to four tasks concurrently. Missed runs coalesce into one when the host comes back online. Run records identify partial completion and failed speakers.
- **Host tools.** View globally registered DSH tools. Configure external plugins and MCP apps in DSH. Availability in a turn depends on the session's permissions and approvals.

## Usage and budgets

Open **Settings → Usage and budgets**. New calls are tracked locally in SQLite after upgrading. Local dates apply to budgets and to ranges including today, this week (starting Monday), this month and all time. Under **Past year**, a darker day used more. The bar chart colors the five most used models. Select a day there or in the bar chart for details, then select it again to restore the range. **Where it went** lists the top 100 models, sessions, agents, rooms, tasks, chains or purposes. Select a session to return to it. Older calls retain their UTC dates for totals and budgets and have no session attribution. These views overlap.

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

## Data and custom endpoints

**Before upgrading**, stop all hosts sharing the profile and back up the entire data folder. Each session now stores its history in SQLite. The old 1,000-message retention limit is gone. Context limits still apply to what the model sees. The first write verifies and migrates the old history, preserving the original as `.json.pre-sqlite` until you delete a message from that session or clear it. Already discarded messages cannot be recovered this way. Avoid concurrent writes by old and new builds. Restore the pre-upgrade backup to downgrade. Deleting a message erases its text from the history file, but not from automatic snapshots or exported backups.

If a session shows “History unavailable”, preserve its files, check other sessions and recover from a known good backup. Desktop and DSH profiles are separate. See [Desktop recovery](../apps/desktop/README.md#recovery) for snapshots, restarts and diagnostics.

Desktop and Cete-managed custom model calls in the plugin retry up to five times when the network drops, the service is busy or throttled, or a reply breaks off halfway. Waits double from about 1 to 16 seconds, and the reply shows “Reconnecting 2/5”. Reconnecting rewrites that part of the reply and never repeats a tool that already ran. Stopping the run cancels the wait. Rejected keys, spent accounts and certificate errors are not retried. Native DSH models use the host’s retry policy.

A damaged memory or skills file is replaced with an empty one. A damaged session list is rebuilt from the chat history, and those sessions become read-only. The original stays in the `damaged` folder of the data directory. On Desktop you can get the content back from an automatic snapshot.

- **Where it is stored.** Conversations, agents, skills, attachments and room notes stay on the host, under `$DSH_HOME/cete` by default. Back up that whole folder, and separately any local folders you linked.
- **Who receives it.** Chat messages go to the model service you chose. Agent uses the models and tools configured in DSH.
- **After changing the address of a custom endpoint,** enter its API key again. Use the final address, because custom requests reject redirects.
- **Keys in environment variables.** Host administrators can set `CETE_MODEL_ENV_BINDINGS` when starting DSH to bind permitted variable names to service URLs, for example `{"MY_PROVIDER_API_KEY":"https://provider.example/v1"}`. Then enter the variable name under **Instructions** on the agent page. Cete reads a variable only when the address matches.

To learn how Cete works or to contribute, see [Developing Cete](../CONTRIBUTING.en.md). Cete is released under the [MIT License](../LICENSE).
