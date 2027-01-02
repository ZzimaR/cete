<div align="center">

<img src="docs/screenshots/banner.svg" width="100%" alt="Cete, with a pixel-art crew of whales and sea creatures swimming around the name">

### Cete is an open-source desktop app for working with AI agents.

[![License](https://img.shields.io/github/license/ZzimaR/cete?style=flat-square&color=3973ed)](LICENSE)

English · [简体中文](README.zh-CN.md)

[Get started](#get-started) · [User guide](docs/guide.en.md) · [Contribute](CONTRIBUTING.en.md)

</div>

Build persistent AI agents with their own models, memory, skills, and permissions. Work with them individually or bring them together as a team. Cete handles context, coordination, task execution, and review, so your agents can work together across sessions and projects.

## How Cete runs a team

<table>
<tr>
<td width="50%" valign="top">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/readme/en/team-dark.webp">
  <img src="docs/screenshots/readme/en/team-light.webp" width="100%" alt="A coordinator assigns two agents, collects their findings and recommends an internal rollout">
</picture>

**One room, many agents**<br>
Describe the task and Cete picks who replies. Mention several members to hear independent views or ask one to build on another’s work.

[Smart collaboration](docs/guide.en.md#smart-collaboration)

</td>
<td width="50%" valign="top">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/readme/en/review-dark.webp">
  <img src="docs/screenshots/readme/en/review-light.webp" width="100%" alt="A message that assigns Orca as worker and Lumi as reviewer, with two acceptance checks and one retry">
</picture>

**A reviewer who can’t touch the files**<br>
In a delivery review, Cete prevents the reviewer from editing files or running commands. The reviewer can send work back for changes up to the limit you set.

[Assignment and review](docs/guide.en.md#assignment-and-review)

</td>
</tr>
<tr>
<td width="50%" valign="top">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/readme/en/memory-dark.webp">
  <img src="docs/screenshots/readme/en/memory-light.webp" width="100%" alt="An agent answers with the saved travel budget format and shows the memory it used">
</picture>

**Memory you can trace**<br>
Cete Coda can find Chinese and English statements in the current direct chat locally, without a model download. Personal preferences, lessons learned by one agent and team decisions have separate scopes. Members can also find public, independently reviewed work in the same room and project. Each reply can show which memories it used.

[Memory and sources](docs/guide.en.md#cete-coda)

</td>
<td width="50%" valign="top">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/readme/en/inbox-dark.webp">
  <img src="docs/screenshots/readme/en/inbox-light.webp" width="100%" alt="Inbox shows a file edit waiting for approval and a question from a teammate">
</picture>

**Work that waits for you**<br>
Questions and approval requests appear under **Tasks → Notifications**. If a room member is interrupted, resume that turn without repeating the work of earlier speakers.

[Task notifications](docs/guide.en.md#6-resolve-blockers-in-tasks--notifications)

</td>
</tr>
</table>

<p align="center"><sub>Screenshots from Cete Desktop with sample conversations and files · <a href="docs/guide.en.md#demos">Watch the demos</a></sub></p>

Give each agent its own **model**, hosted or local. Write **skills** once and let agents load them when they’re relevant, and put recurring work on a **schedule**.

## Get started

[Windows x64 beta downloads](https://github.com/ZzimaR/cete/releases?q=desktop-v) list the `Cete-Setup-…-win-x64.exe` installer once a beta is published. Quit any running copy of Cete from the tray before installing. The beta installer is unsigned.

To run from source, install Git, Node.js 24 and pnpm 11 or later.

```powershell
git clone --recurse-submodules https://github.com/ZzimaR/cete.git
cd cete
pnpm install --frozen-lockfile
pnpm run desktop:dev
```

Choose a provider on the first screen and select **Test and connect**. You can use a hosted model, a local server such as Ollama or LM Studio, or a compatible endpoint. Choose a model that supports tool calls for Agent mode.

Download ChatGPT or Antigravity under **Plugins → Marketplace**. Neither ships with Cete. Installation restores existing account files. Each plugin supplies its models, account flow, usage animation and sandboxed views.

[Official plugins](https://github.com/ZzimaR/cete-plugins) · [Desktop setup, packaging and data import](apps/desktop/README.md#english) · [Optional MCP tools, browser access and Windows controls](apps/desktop/EXTENSIONS.md#english)

For the **DeepSeek Harness (DSH) plugin**, install [`dsh-cete` from npm](https://www.npmjs.com/package/dsh-cete). The [plugin installation guide](https://github.com/ZzimaR/cete/tree/dsh-plugin#install-the-dsh-plugin) covers DSH setup.

## Give the team a project

Open **Crew Dock → Team templates**, pick a team and check its members and permissions. Choose a project folder in the room. Send a message in the regular composer.

> Find out why the import is slow, improve it and give me a simple page that shows the difference.

The lead can ask for separate proposals, resolve disagreements and assign work. Open **Side panel → Flow** to check who is doing what and which results have been verified. Leave Cete running for longer jobs. Some operations still need your approval. [How assignment and review work](docs/delivery.en.md)

New sessions in the same room and project can refer to public work that passed independent review. Coda excludes those references in another project, in a clean session or after withdrawal. [How memory is scoped](docs/memory.en.md)

## Try a two-agent review

To choose both members yourself, select **+ Message tools → Review delivery**. Replace the two names below with mentions of your teammates.

> @Writer @Reviewer Write a two-sentence summary of our survey. Of 40 respondents, 12 asked for offline access. Include the percentage and avoid making claims about all users.

The first agent drafts the summary. The second reviews it read-only. Open the review history and check two things yourself. Does it say **30%**? Does it say **of respondents**? You can set a revision limit before sending.

Select **+ Message tools → Choose members → Parallel** to compare two independent summaries, or choose **Sequence** to have an analyst check the numbers before a writer drafts the summary.

[Smart collaboration](docs/guide.en.md#smart-collaboration) · [Assignment and review](docs/guide.en.md#assignment-and-review) · [Memory and sources](docs/guide.en.md#cete-coda)

Your model provider receives the context for each turn. Parallel replies, reviews and revisions can add usage. Check folder permissions before granting access and verify the actual files and test results before shipping.

## Contributing

Start with the [code map](CONTRIBUTING.en.md) to find the right package. Run `pnpm run verify` from the repository root to check your changes.

[Report an issue](https://github.com/ZzimaR/cete/issues) · [Changelog](CHANGELOG.md#english) · [Apache-2.0 license](LICENSE)
