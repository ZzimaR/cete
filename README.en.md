<div align="center">

<img src="icon.svg" alt="Cete logo with a whale and calf" width="88" height="88">

# Cete

**A multi-agent workbench for DeepSeek Harness.**

Work one-on-one with a specialist or bring several agents into a **channel** with a shared workspace, channel notes, and task handoffs.

[简体中文](README.md) · **English**

> [!NOTE]
> Cete is under active development. Bug reports, feature requests, and pull requests are welcome. Please include your environment and reproduction steps when reporting a bug. [Open an issue](https://github.com/ZzimaR/dsh-cete/issues/new/choose)

[Install](#install) · [Demos](#demos) · [Architecture](#architecture) · [Collaboration modes](#collaboration-modes) · [Development](#data-and-development)

</div>

<p align="center">
  <img src="docs/screenshots/team-coordinator.gif" alt="A director coordinates storyboarding, narration, and review to deliver a 30-second script for one camera angle" width="860">
  <br><sub>The team has one camera angle to film a 30-second desk-reset tip. The storyboard sets the action, the writer supplies the narration, and the reviewer flags a line the footage cannot support before the director finalizes the script. Recorded in DSH Web with scripted model responses and actual workbench actions.</sub>
</p>

## Install

Cete supports DSH Web and Desktop with DeepSeek Harness `>= 0.2.2-rc.5 <0.3.0`.

1. In DSH, open **Plugins → Add plugin**.
2. Enter `dsh-cete` as the package name, then select **Install**.
3. Enable the plugin if prompted, then open **Cete** in the sidebar. Restart DSH if prompted.

Use the links at the top of this page to switch the documentation language. The workbench currently uses primarily Simplified Chinese, even when DSH is set to English.

<details>
<summary>Install from a GitHub release or a local build</summary>

You can also supply the `dsh-cete.tgz` asset URL from [GitHub Releases](https://github.com/ZzimaR/dsh-cete/releases/latest), or build a local package.

```bash
pnpm install --frozen-lockfile
bundle_dir="$(mktemp -d)"
version="$(node -p 'require("./package.json").version')"
pnpm pack --pack-destination "$bundle_dir"
printf '%s\n' "$bundle_dir/dsh-cete-$version.tgz"
```

For Web, install with `dsh plugin --profile web add "$bundle_dir/dsh-cete-$version.tgz"` and restart the Web host. In Desktop, select the package or enter its URL in the app.

</details>

## Get started

1. Open **Cete** in the DSH sidebar and ask Cete Butler to set up a team. You can also create a specialist or channel with the sidebar’s add buttons.
2. Choose **Chat** for analysis and writing, or **Agent** for work that needs DSH tools or workspace files.
3. Open a direct message from **Agents** or a shared workspace from **Channels** in the sidebar. In channels, use `@name` to choose the first teammate or let Cete route the request.

## Demos

### Set up a team and message a specialist

Ask Cete Butler to set up the video team, then message the writer for two opening lines built around the same idea.

<details>
<summary>Demo: Set up a team and message a specialist</summary>
<p align="center">
  <img src="docs/screenshots/dm.gif" alt="Cete Butler creates a video production channel and four specialists, then the user messages the writer" width="860">
</p>
</details>


### Hand off work in a shared workspace

The writer saves a draft to a shared workspace. The reviewer spots a shot that requires a second camera angle, suggests a change, and hands the script back for revision. Open the channel panel to see the updated file.

<details>
<summary>Demo: Hand off work in a shared workspace</summary>
<p align="center">
  <img src="docs/screenshots/team-relay.gif" alt="A writer saves the script, a reviewer reads and critiques it, and the writer revises the same file" width="860">
</p>
</details>


### Build and verify a software feature

A task board loses its column order when reopened. One agent reproduces the failure and implements persistence. A second agent independently adds tests for a first visit and invalid saved data, then runs all three regression cases.

<details>
<summary>Demo: Build and verify a software feature</summary>
<p align="center">
  <img src="docs/screenshots/software-feature.gif" alt="Two agents reproduce and fix a task-board sorting bug, then run three regression tests in a shared workspace" width="860">
</p>
</details>
### Save and recall memory

Save a preference in **Memory Center** for videos that viewers watch on mute. Ask for an ending in a later turn and the reviewer supplies a shot and an on-screen caption. Expand the reply’s context details to see the recalled preference. You can also save a memory from a message.

<details>
<summary>Demo: Save and recall memory</summary>
<p align="center">
  <img src="docs/screenshots/memory.gif" alt="The user saves a silent-viewing preference and checks it under the suggested ending" width="860">
</p>
</details>


- **User memory** holds preferences across conversations, such as putting essential information in on-screen captions.
- **Role memory** holds experience tied to one specialist.
- **Channel memory** holds decisions scoped to a channel. For instructions every member should see on each turn, use **Channel Notes** in the channel panel.

### Reuse a skill

Invoke the storyboard skill with `/` to turn rough actions into a timed table with shots and narration. Create a skill, install a template, or import a `SKILL.md` in **Skill Center**. Bind a skill in **Models and Skills** for recurring use.

<details>
<summary>Demo: Reuse a skill</summary>
<p align="center">
  <img src="docs/screenshots/skills.gif" alt="The user inspects the storyboard skill, invokes it from the composer, and checks the skill loaded for that reply" width="860">
</p>
</details>


### Send work to the background

Ask the reviewer in **Task Center** to compare two possible video titles, then switch back to the conversation. **Inbox** shows the recommended title and why someone can understand it in two seconds.

The **群聊默认** setting at the top of the room controls who replies and how members collaborate. Send normally to use that setting. For a single message, open **＋** in the composer. Choose **后台并行** to start mentioned members together or **后台接力** to start each member after the preceding member succeeds. For sequential work, put the mentions first, e.g. `@Dev @QA Fix and verify the login flow`. **本次由总管带队** asks the first member to coordinate and summarize. Click the tag to cancel the override. It also clears after submission.

The host saves submissions and continues when the tab disconnects. Reopen the conversation to edit, remove or prioritize queued messages. Prioritizing leaves current work running. Busy native agents take turns across conversations. Check history before resending an interrupted message. Ordinary mentions start independent requests. Use **插话** or include the task ID to update an existing task.

- Use `@Dev progress` for a status update or **插话** on a task to add instructions.
- Use `@Dev pause` and `@Dev resume`. Resuming starts a new turn with the original task, additional instructions and existing workspace files. Dependent tasks keep waiting during a pause.
- Use `@Dev cancel` to stop the task and its waiting dependents. If a member has several tasks, specify the task ID shown in chat or use the controls on the task card.

<details>
<summary>Demo: Send work to the background</summary>
<p align="center">
  <img src="docs/screenshots/task-inbox.gif" alt="A video-title comparison runs in the background and its recommendation appears in Inbox" width="860">
</p>
</details>


<details>
<summary>Workspace, memory, and skill settings</summary>

| Setting | Where to find it | Scope |
| --- | --- | --- |
| Shared working directory | Channel panel or channel editor | Agents in the current channel |
| Agent working directory | Agent editor → Advanced | Direct messages with that agent |
| Channel notes | Channel panel or channel editor | All members in the current channel |
| Standing role memory | Agent editor → Advanced | The selected agent, subject to channel memory settings |
| Skill bindings | Agent editor → Models and Skills | Always enabled, matched to the request, or manually invoked |

Cete uses a managed workspace when the working directory is empty. DSH sandbox and approval settings govern file and command access. You can also mention or message individual teammates from the channel panel.

</details>

## Architecture

Cete assembles context for each speaker. Memory brings in relevant information, skills supply reusable instructions, and Agent mode connects to DSH tools.

```mermaid
flowchart TD
    Entry["Cete Workbench<br/>Direct messages · Channels · Tasks"]
    Routing["Collaboration<br/>Speaker selection · Handoffs · Private consultation"]
    Memory["Memory recall<br/>User · Role · Channel"]
    Standing["Standing context<br/>Role instructions · Channel notes"]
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

Teammates can consult each other with `cete_dm`. The result is available to the current task, and members can also use clickable mentions in their public replies.

The workbench supports text and image attachments, queue and handoff status, expandable reasoning and tool steps, cancellation, long-context compaction, and per-turn timeouts from 10 to 1800 seconds. A failed or interrupted speaker can resume without restarting completed speakers. Image input requires a compatible model.

An agent's **消息** (Messages) and **团队动态** (Team Activity) tabs show its direct messages and contributions across channels. Select an activity item to return to the original channel.

## Day-to-day use

- **History search.** Search saved direct messages and channel messages, preview matches in context, and jump to a conversation.
- **Scheduled tasks.** Send a prompt to an agent or channel on a minute interval or standard five-field cron expression such as `0 9 * * *`. Cete runs up to four tasks concurrently. Missed runs coalesce into one when the host comes back online. Run records identify partial completion and failed speakers.
- **Host tools.** View globally registered DSH tools. Configure external plugins and MCP apps in DSH. Availability in a turn depends on the session's permissions and approvals.

## Tool interface

| DSH tools | Purpose |
| --- | --- |
| `cete_status`, `cete_bot_list` | Inspect runtime status, models, agents, and channels |
| `cete_bot_manage`, `cete_history` | Manage agents and channels, and read recent messages |
| `cete_ask`, `cete_ask_team` | Ask a single agent, a channel, or multiple agents. Background execution is available with DSH jobs. |
| `cete_attachment_upload`, `cete_attachment_download` | Save attachments, inspect metadata, and preview text |

## Data and development

The workbench calls the host-side Cete Runtime through `/api/cete/*` and receives run events over SSE. A shared context builder loads memory and skills for direct messages, channels, and scheduled runs. SQLite FTS5 supports scoped memory retrieval. The task service manages background delegation, and the scheduler manages recurring runs.

Cete stores conversations, agents, skills, channel notes, attachments, and managed workspaces on the host under `$DSH_HOME/cete` by default. Back up this directory and any separately bound local directories. Chat sends requests to the selected OpenAI-compatible endpoint when one is configured. Agent uses the host's model and tools.

When changing a custom endpoint, enter the API key for the new service. Host administrators can set `CETE_MODEL_ENV_BINDINGS` to map permitted environment variable names to service URLs, for example `{"MY_PROVIDER_API_KEY":"https://provider.example/v1"}`. Enter the variable name in the agent editor. Cete reads it only when the configured URL matches. Use the final endpoint URL because custom requests reject redirects.

Development requires Node.js 22+ and pnpm. Use a disposable DSH Web environment for development and browser tests.

```bash
pnpm install --frozen-lockfile
pnpm run verify
dsh plugin --profile web add "link:$(pwd)"
dsh web
```

Install Chromium with `pnpm exec playwright install chromium`. Then run `CETE_WEB_URL="..." pnpm run test:browser` with the URL printed by the disposable Web host.

Released under the [MIT License](LICENSE).
