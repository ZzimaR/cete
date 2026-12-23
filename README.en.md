<div align="center">

<img src="icon.svg" alt="Cete" width="72">

# Cete

**Bring AI specialists into one channel and work on a shared project in DeepSeek Harness.**

[简体中文](README.md) · [Updates](#updates) · [Install](#install) · [User guide](docs/guide.en.md) · [Feedback](https://github.com/ZzimaR/cete/issues/new/choose)

**Four agents, one shared queue.** Watch the team add priority scheduling to [p-limit](https://github.com/sindresorhus/p-limit) in a local copy, then fix an ordering bug after a follow-up.

<img src="docs/screenshots/en/software-feature.gif" width="850" alt="Pico reproduces the missing API, Orca implements priority queues, Coral adds types and docs, and Lumi runs integration tests">

<sub>Live DSH Web recording · DeepSeek Flash · 25 fps · Waits shortened · <a href="docs/screenshots/en/software-feature.png">View result</a></sub>

</div>

## Updates

**v0.3.0 · Collaboration memory and review history**

Record why a room decided something and when to reconsider. Review the original request, returns and shared memory count after delivery. Confirm correction and rework lessons before reuse. Semantic recall defaults off. Background extraction and organization can consume model quota. Back up data before upgrading. The local database expands automatically after restart. [Guide](docs/guide.en.md) · [Upgrade notes](CHANGELOG.md#english)

**v0.2.3 · Repository rename and installation guides**

The GitHub repository moved to [ZzimaR/cete](https://github.com/ZzimaR/cete). The npm package remains `dsh-cete`. The installation guides have been updated.

**v0.2.2 · Long conversations and workspace previews**　[Full changelog and upgrade notes](CHANGELOG.md#english) · [Published releases](https://github.com/ZzimaR/cete/releases)

- **Carry instructions through long conversations.** Room handoffs retain the current request. If summarization fails, teammates still receive excerpts from earlier messages.
- **Check files in place.** Open read-only previews of supported source files and documents from workspace links in chat.

- **Follow assignments and reviews.** Answer questions in Flow and inspect checklist evidence in Results. Workers can take other tasks while a review is queued.

- **Describe the outcome.** In an existing project, the reviewer inspects the code read-only and proposes checks. A native DSH Agent runs them within its permissions. See the scope in the channel.
- **Send regressions back to the author.** After a failed test, Cete requests a revision within your limit and reruns local and project checks. Missing exit evidence pauses the task without spending a retry.
- **Inspect the result.** Expand review history to see why each revision came back. Click a file to read it alongside the conversation if it still matches the verified version.
- **Track work in the channel.** Filter tasks by status and pause, resume or steer each one. Running tasks stay visible even with a long backlog of paused work.
- **Try a draft.** New channels and the sidebar guide offer examples with your teammates. You decide when to send. Existing drafts stay intact.

<div align="center">

<img src="docs/screenshots/en/delivery-review.gif" width="760" alt="Dev implements board sorting, QA catches a bug across accounts, and the user opens the verified file">

<sub>Recorded in DSH Web with sample tasks and review data · <a href="docs/screenshots/en/delivery-review.png">View still</a></sub>

</div>

## Install

Supports DSH Web and Desktop with `>=0.2.2-rc.5 <0.3.0 || >=0.3.0-rc.2 <0.4.0`.

Open **Plugins → Add plugin** and enter `dsh-cete` in the package name or URL field. Install and enable **Cete**. If you use DSH Web, you can also install it from the command line.

```bash
dsh plugin --profile web add dsh-cete
```

Check the version in **Plugins**. If the package source offers an older version, paste the [latest release URL](https://github.com/ZzimaR/cete/releases/latest/download/dsh-cete.tgz) into the package field.

Restart the Web host after installing from the command line. Existing users can check for updates in **Plugins**. The repository rename requires no reinstall. [GitHub Releases and local builds](docs/guide.en.md#install)

## Start with one message

1. Ask **Cete Butler** to create a developer and a reviewer. Use native **Agent** roles for file access. In their channel, open **Guide → Connect a local project**, choose the working folder and save.
2. Type `@Dev Remember my board order after a refresh. Keep each account’s settings separate.` Use a teammate’s actual name. Click **Add reviewer**, check the roles and send.
3. Follow progress in **Channel panel → Room tasks**. On delivery, click **View review history** for the plan, feedback and test results.

Checks cover only the selected files and tests. Cete flags missing regression coverage. Reviews and retries use additional model calls. Previews support UTF-8 text up to 256 KiB. The reply archive excludes workspace source files.

## More ways to use Cete

| Workflow | What you can do |
| --- | --- |
| [Private chats and group discussions](docs/screenshots/en/dm.gif) | Ask a specialist, let a lead delegate, or run a roundtable to compare ideas. |
| [Parallel work and handoffs](docs/screenshots/en/team-relay.gif) | Research two topics at once or have an editor wait for a draft. Share project folders and notes. |
| [Background work](docs/screenshots/en/task-inbox.gif) | Add instructions, pause or resume a task. Schedule recurring work and collect results in Inbox. |
| [Memory](docs/screenshots/en/memory.gif) and [skills](docs/screenshots/en/skills.gif) | Keep personal, role and channel preferences separate. Turn a routine into a skill and invoke it with `/`. |

Cete stores conversations and managed workspaces under `$DSH_HOME/cete` by default. Model requests go to the configured service. Review teammate permissions before connecting a directory.

[User guide and demos](docs/guide.en.md) · [Development and tests](docs/guide.en.md#data-and-development) · [Tool interface](docs/guide.en.md#tool-interface) · [MIT](LICENSE)
