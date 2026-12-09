<div align="center">

<img src="icon.svg" alt="Cete logo with a whale and calf" width="88" height="88">

# Cete

**A multi-agent workbench for DeepSeek Harness.**

Work one-on-one with a specialist or bring several agents into a **project channel** with a shared workspace, project notes, and task handoffs.

**English** · [简体中文](README.zh-CN.md)

[Install](#install) · [Get started](#get-started) · [Collaboration modes](#collaboration-modes) · [Project channels and memory](#project-channels-and-memory) · [Data and development](#data-and-development)

</div>

> [!NOTE]
> Cete is under active development. Bug reports, feature requests, and pull requests are welcome. Please include your environment and reproduction steps when reporting a bug. [Open an issue](https://github.com/ZzimaR/dsh-cete/issues/new/choose)

<p align="center">
  <a href="docs/screenshots/team-coordinator.gif"><img src="docs/screenshots/team-coordinator.gif" alt="A coordinator assigns work to a designer and a growth adviser, then summarizes the decision" width="860"></a>
  <br><sub>DSH Web in light mode, using DeepSeek Flash</sub>
</p>

## Demos

| Scenario | What it shows | Media |
| --- | --- | --- |
| Direct messages and Cete Butler | Set up a team by chatting with the built-in Butler. In one-on-one chats, view reasoning, attach files, and revisit team activity. | [Demo](docs/screenshots/dm.gif) · [Screenshot](docs/screenshots/dm.png) |
| Coordinator channel | The first member assigns tasks with mentions and provides a final summary. | [Demo](docs/screenshots/team-coordinator.gif) · [Screenshot](docs/screenshots/team-coordinator.png) |
| Relay channel | A developer uses native DSH file and terminal tools, then hands off to a tester for independent verification. | [Demo](docs/screenshots/team-relay.gif) · [Screenshot](docs/screenshots/team-relay.png) |

## Install

Cete supports DSH Web and Desktop with DeepSeek Harness `>= 0.2.2-rc.5 <0.3.0`.

1. In DSH, open **Plugins → Add plugin**.
2. Enter `dsh-cete` as the package name, then select **Install**.
3. Enable the plugin if prompted, then open **鲸集** in the sidebar. Restart DSH if prompted.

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

1. **Ask Cete Butler.** Open **鲸集** and select the first toolbar icon. Pick a quick prompt or describe the agent or project channel you need.
2. **Start from a template or draft.** The second toolbar icon opens **模板与草稿** (Templates and Drafts). Choose a preset for research, editorial review, or software delivery, or generate and edit a draft before creating its agents.
3. **Choose a run mode.** Use **Agent** for file operations and commands with the model and native tools configured in DSH. Use **Chat** for discussion, advice, and review.
4. **Start a conversation.** Open an agent for a direct message, or assign work in a project channel. For example, ask `@Developer` to write a module and hand off to `@Tester` to write and run independent tests.

## Collaboration modes

- **Coordinator.** The first member receives the request, assigns work with mentions, and summarizes the result.
- **Relay.** Mention the first agent with `@name`. Agents can mention teammates to hand off dependent work.
- **Roundtable.** Members can contribute over several rounds or use `[PASS]` to skip. The discussion ends when nobody has more to add or the turn limit is reached.
- **Single round.** Each selected member replies once in order.
- **In-channel consultation (`cete_dm`).** An Agent can consult a teammate and use the result in the current task while keeping the standalone direct-message history separate.

The workbench supports text and image attachments, queue and handoff status, expandable reasoning and tool steps, cancellation, long-context compaction, and per-turn timeouts from 10 to 1800 seconds. A failed or interrupted speaker can resume without restarting completed speakers. Image input requires a compatible model.

An agent's **消息** (Messages) and **团队动态** (Team Activity) tabs show its direct messages and contributions across project channels. Select an activity item to return to the original channel.

## Project channels and memory

Open **项目面板** (Project Panel) at the top right of a channel to edit shared notes, browse the workspace, and mention or message members.

| Setting | Where to find it | Scope |
| --- | --- | --- |
| Project working directory | Project editor or Project Panel | Shared by Agent members in this channel |
| Agent working directory | Agent editor → Advanced | Used for the agent's direct messages |
| Agent memory | Agent editor → Advanced | When enabled, applies to the agent in direct messages and project channels |
| Project notes | Project Panel or project editor | Shared with members of the current channel |
| Skill library and templates | Cete sidebar → Settings | Reusable instructions for the current Cete instance |
| Assigned skills | Agent editor → Models and Skills | Used by the selected agent in Chat and Agent modes |

Cete provides a managed workspace when the directory setting is empty. DSH sandbox and approval settings govern agent file access and command execution.

## Day-to-day use

- **History search.** Search saved direct messages and project channel messages, preview matches in context, and jump to a conversation.
- **Memory.** Find and edit agent memory and shared project notes.
- **Scheduled tasks.** Send a prompt to an agent or channel on a minute interval or standard five-field cron expression such as `0 9 * * *`. Cete runs up to four tasks concurrently. Missed runs coalesce into one when the host comes back online. Run records identify partial completion and failed speakers.
- **Host tools.** View globally registered DSH tools. Configure external plugins and MCP apps in DSH. Availability in a turn depends on the session's permissions and approvals.

## Tool interface

| DSH tools | Purpose |
| --- | --- |
| `cete_status`, `cete_bot_list` | Inspect runtime status, models, agents, and channels |
| `cete_bot_manage`, `cete_history` | Manage agents and channels, and read recent messages |
| `cete_ask`, `cete_ask_team` | Ask a single agent, a project channel, or multiple agents. Background execution is available with DSH jobs. |
| `cete_attachment_upload`, `cete_attachment_download` | Save attachments, inspect metadata, and preview text |

## Data and development

Cete stores conversations, agents, skills, project notes, attachments, and managed workspaces on the host under `$DSH_HOME/cete` by default. Back up this directory and any separately bound project directories. Chat sends requests to the selected OpenAI-compatible endpoint when one is configured. Agent uses the host's model and tools.

When changing a custom endpoint, enter the API key for the new service. Host administrators can set `CETE_MODEL_ENV_BINDINGS` to map permitted environment variable names to service URLs, for example `{"MY_PROVIDER_API_KEY":"https://provider.example/v1"}`. Enter the variable name in the agent editor. Cete reads it only when the configured URL matches. Use the final endpoint URL because custom requests reject redirects.

Development requires Node.js 22+ and pnpm. Use a disposable DSH Web environment for development and browser tests.

```bash
pnpm install --frozen-lockfile
pnpm run verify
dsh plugin --profile web add "link:$(pwd)"
dsh web
```

Install Chromium with `pnpm exec playwright install chromium`. Then run `CETE_WEB_URL="..." pnpm run test:browser` with the URL printed by the disposable Web host. See [verification notes](docs/verification.md) for live-model test results.

Released under the [MIT License](LICENSE).
