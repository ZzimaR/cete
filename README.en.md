<div align="center">

<img src="icon.svg" alt="Cete" width="72">

# Cete

**Give AI agents different jobs in DeepSeek Harness. Review their replies, files and checks in one room.**

[简体中文](README.md) · [Install the DSH plugin](#install) · [User guide](docs/guide.en.md) · [Changelog](CHANGELOG.md) · [Feedback](https://github.com/ZzimaR/cete/issues)

</div>

> [!NOTE]
> **Cete is under active development.** Expect major updates to memory and multi-agent collaboration in upcoming releases. Features, interfaces and settings may change. We’ll document important changes in the [changelog](CHANGELOG.md). We welcome bug reports and suggestions in [Issues](https://github.com/ZzimaR/cete/issues).

![Orca and Lumi reply in order, then the reader switches between invitation code and test notes beside the conversation](docs/screenshots/en/software-feature.gif)

**From a duplicate invite to a verified fix.** Recorded in DSH Web at 50 fps with local simulated replies and sample files. [Play GIF](docs/screenshots/en/software-feature.gif) · [View still](docs/screenshots/en/software-feature.png) · [More demos](docs/guide.en.md#demos)

## What’s new

### v0.3.2

- **Diagrams and formulas.** Flowcharts in replies are drawn in place, and math is typeset.
- **Quote a selection.** Select a passage in a reply and ask about it. One message can quote up to 5 passages.
- **Simpler memory screens.** The memory page, the sources below a reply and the memory settings are reorganized, and one click takes you back to the original message.
- **Avatars.** Use a photo as an avatar, or pick one of five new room pictures.
- **Cleaner rooms.** Room replies no longer sit in boxes, links are blue, and small tables no longer stretch across the reply.
- **Reasoning effort per session.** Each session keeps its own effort level.
- **Clearer feedback.** Pixel animations show thinking and tool use, buttons respond when pressed, and icons show their names when you point at them.

### v0.3.1

- **Lost context fixed.** Recent chat no longer drops out of the context when Atlas is on.
- **Knows today’s date.** Chat mode requests now include the current date, so the model no longer guesses.
- **Easier to trace memories.** A note explains why memory was not used, and viewing an original message pages back to find it.
- **Atlas in one step.** Cete asks first if other options must be turned on too.

### v0.3.0

Since v0.2.3, you can keep separate project sessions in a room, ask members for independent opinions or hand off work in order, and return to the original session to review the result.

- **A redesigned workbench.** Start with Butler and choose agents and teams in Crew Dock. Open code, notes and test reports side by side with chat. Inbox collects questions and approval requests.
- **Project sessions.** Keep histories and project notes separate. Branch from a reply or open a clean session to pause long-term memory reads and writes. Sessions can still share a directory.
- **Collaboration and review.** Mention several members for independent answers, or specify an order for a handoff. Assign a worker and a read-only reviewer and inspect requests for changes, revisions and follow-up checks.
- **Memory and sources.** Keep personal preferences, agent experience and room decisions separate. Chinese DMs can opt in to Atlas quote recall to check corrections and sources. The trial and conversational reminders are off by default.

## Release plans

**The DSH plugin is the only officially released edition.** A standalone Cete desktop app is planned for **Windows and macOS**. It has no public release or confirmed date yet. The instructions below install the plugin.

## Install

Open **Plugins → Add plugin** in DSH, enter `dsh-cete`, then install and enable **Cete**. The plugin runs in DSH Web and DSH Desktop with `>=0.2.2-rc.5 <0.3.0 || >=0.3.0-rc.2 <0.4.0`. For DSH Web you can also run the following command and restart the host.

```bash
dsh plugin --profile web add dsh-cete
```

**Upgrading from v0.2.3** — Let writes finish, stop the host and back up the entire `$DSH_HOME/cete` directory and external projects. Start DSH, update Cete in Plugins and restart. The local schema upgrades automatically on first use. To downgrade, use the previous package and your pre-upgrade backup. [Packages and local builds](docs/guide.en.md#install)

## First steps

1. Open **Cete Butler** and follow the instructions to connect a model. Preview a team in **Crew Dock → Team templates** and check its members and permissions before adding it.
2. Open the room and substitute your members’ names. Try `@A and @B assess launch risks independently`, then `@A draft the announcement, then @B review it`. You can change the order above the composer before sending.
3. For independent checks, choose **This message → Review delivery** and specify acceptance criteria. File work requires an Agent with appropriate permissions. Check the working directory and approval requests.

Models receive the context assembled for each turn. Parallel answers, background learning, reviews and revisions can add usage. Review covers only the selected evidence and checks. Inspect the files and test results before shipping.

[Atlas trial](docs/guide.en.md#trying-atlas-quote-recall) · [Collaboration modes](docs/guide.en.md#collaboration-modes) · [Tool interface](docs/guide.en.md#tool-interface) · [Data and development](docs/guide.en.md#data-and-development) · [MIT](LICENSE)
