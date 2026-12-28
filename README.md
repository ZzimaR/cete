<div align="center">

<img src="docs/screenshots/banner.svg" width="100%" alt="Cete, with a pixel-art crew of whales and sea creatures swimming around the name">

### Cete is an open-source, agent-first desktop harness.

[![Release](https://img.shields.io/github/v/release/ZzimaR/cete?style=flat-square&color=3973ed)](https://github.com/ZzimaR/cete/releases)
[![npm](https://img.shields.io/npm/v/dsh-cete?style=flat-square&color=3973ed)](https://www.npmjs.com/package/dsh-cete)
[![License](https://img.shields.io/github/license/ZzimaR/cete?style=flat-square&color=3973ed)](LICENSE)

English · [简体中文](README.zh-CN.md)

[Run Desktop](#run-desktop) · [Install the DSH plugin](#install-the-dsh-plugin) · [User guide](docs/guide.en.md) · [Contribute](CONTRIBUTING.en.md)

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
Agents can work in parallel, take turns or delegate through a coordinator. You can change the order for a single message before sending it.

[Collaboration modes](docs/guide.en.md#collaboration-modes)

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
Personal preferences, lessons learned by one agent and team decisions have separate scopes. Each reply can show which memories it used.

[Memory and sources](docs/guide.en.md#trying-atlas-quote-recall)

</td>
<td width="50%" valign="top">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/readme/en/inbox-dark.webp">
  <img src="docs/screenshots/readme/en/inbox-light.webp" width="100%" alt="Inbox shows a file edit waiting for approval and a question from a teammate">
</picture>

**Work that waits for you**<br>
Questions and approval requests go to **Inbox**. If a room member is interrupted, resume that turn without repeating the work of earlier speakers.

[Tasks and Inbox](docs/guide.en.md#6-resolve-blockers-in-inbox)

</td>
</tr>
</table>

<p align="center"><sub>Screenshots from Cete Desktop with sample conversations and files · <a href="docs/guide.en.md#demos">Watch the demos</a></sub></p>

Give each agent its own **model**, hosted or local. Write **skills** once and let agents load them when they’re relevant, and put recurring work on a **schedule**.

## Get started

**Cete Desktop** runs on its own. The Windows x64 development build is available from source. **The DeepSeek Harness (DSH) plugin** is the only published edition. The two apps keep separate profiles by default.

### Run Desktop

On Windows x64, install Git, Node.js 24 and pnpm 11 or later. No DSH installation is required.

```powershell
git clone https://github.com/ZzimaR/cete.git
cd cete
pnpm install --frozen-lockfile
pnpm run desktop:dev
```

Choose a provider on the first screen and select **Test and connect**. You can use a hosted model, a local server such as Ollama or LM Studio, or a compatible endpoint. Choose a model that supports tool calls for Agent mode.

[Desktop setup, packaging and data import](apps/desktop/README.md#english) · [Optional MCP tools, browser access and Windows controls](apps/desktop/EXTENSIONS.md#english)

### Install the DSH plugin

In DSH Web or DSH Desktop, open **Plugins → Add plugin**, enter `dsh-cete`, then install and enable **Cete**. For DSH Web, you can also run the command below and restart the host.

```sh
dsh plugin --profile web add dsh-cete
```

[Check compatible DSH versions and upgrade steps](docs/guide.en.md#install). If you’re upgrading from v0.2.3, stop the host and back up `$DSH_HOME/cete` and your external projects first.

## Try a two-agent review

Open **Crew Dock → Team templates**, pick a team and check its members and permissions. In the room, choose **This message → Review delivery**. Replace the two names below with mentions of your teammates.

> @Writer @Reviewer Write a two-sentence summary of our survey. Of 40 respondents, 12 asked for offline access. Include the percentage and avoid making claims about all users.

The first agent drafts the summary. The second reviews it read-only. Open the review history and check two things yourself. Does it say **30%**? Does it say **of respondents**? You can set a revision limit before sending.

Try the same survey in **Parallel** to compare two independent summaries, or choose **Sequence** to have an analyst check the numbers before a writer drafts the summary.

[Collaboration modes](docs/guide.en.md#collaboration-modes) · [Assignment and review](docs/guide.en.md#assignment-and-review) · [Memory and sources](docs/guide.en.md#trying-atlas-quote-recall)

Your model provider receives the context for each turn. Parallel replies, reviews and revisions can add usage. Check folder permissions before granting access and verify the actual files and test results before shipping.

## Contributing

Desktop and the DSH plugin share the same interface and runtime. Start with the [code map](CONTRIBUTING.en.md) to find the right package. Run `pnpm run verify:all` from the repository root to check both editions.

[Report an issue](https://github.com/ZzimaR/cete/issues) · [Changelog](CHANGELOG.md#english) · [MIT license](LICENSE)
