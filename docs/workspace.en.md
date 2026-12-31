# Folders and permissions

[简体中文](workspace.md) · [User guide](guide.en.md) · [Memory](memory.en.md) · [Assignment and review](delivery.en.md) · [Folders and permissions](workspace.en.md)

Where agents work, what they can change and how to undo it.

[Projects](#rooms-projects-and-sessions) · [Undo](#review-files-and-undo-changes) · [Several folders](#work-across-directories) · [Permissions](#execution-permissions) · [Troubleshooting](#troubleshooting)

## Rooms, projects and sessions

- A **room** decides who does the work. Its members, collaboration mode and room agreement apply to all its projects.
- A **project** is a folder with its own conventions and the decisions that only matter there. One room can work on several projects, and several rooms or agents can share a project.
- A **session** is one conversation in a project. Sessions without a folder use the directory managed by Cete.

The sidebar lists sessions under each agent or room and shows the working folder beside the session title. Choose **Sort and display → Working folder → Group by folder** to organize sessions by directory. Grouping only changes this computer’s sidebar. Members, files and memory stay the same.

1. Click **New session** and type right away to keep the current working folder. You can also pick a recent folder, **Choose folder…** or **Start from scratch**. Starting from scratch uses the Cete-managed workspace and keeps existing files. Choose **Clean context** to skip prior messages and long-term memory.
2. You can also change folders below the message box. Drafts keep their text. Changing folders in a saved conversation starts a new session. Click the original session in the sidebar to resume it. Removing a recent folder only tidies the current agent or room’s menu. To browse files, review changes or open a terminal in a newly selected folder before sending a message, click **Start session in this folder**.
3. In a room or direct chat, click the folder under the composer and choose **Session folders → Add folder**. New folders start read-only. Choose **Allow edits** or **Set primary** as needed, then save. Changing the primary keeps each folder’s access, the conversation history and the original project for memory. You can change folders and permissions during a reply. Local agents pick up changes at the next step. Running commands continue.
4. Use the shield button to change permissions for the current session. Full access requires confirmation. Unsandboxed commands can reach outside the workspace. File tools stay restricted to authorized folders. Chat mode has no file tools. Read-only agent restrictions still apply. New sessions and branches do not copy temporary permission increases.
5. Use **Project conventions** for up to 2,400 characters of build instructions, delivery formats or other notes. Every agent and room working in the project shares one copy. Clean sessions skip it. If an earlier version saved different notes for different agents, they are listed when you open it and you decide what to keep.
6. After renaming or moving the folder, choose **The folder has moved…** and pick its new location. Sessions, conventions and memories follow. No files are moved.

See [memories for one project](memory.en.md#memories-for-one-project) for how memory follows projects.

## Review files and undo changes

Click a file link such as `reports/result.csv` in a reply to preview the current file in the side panel. CSV previews show up to 250 rows and 50 columns. The change card below a reply opens the recorded diff and both versions. Expand the card to see more than three files.

- Capture covers supported file tools in the primary and additional folders. Matching file names are distinguished by folder. Each UTF-8 version is limited to 256 KiB, with up to 64 files and 4 MiB of content per turn. Shell commands, binaries, links, suspected secrets and changes that cannot be fully compared are excluded from undo.
- Confirm undo or reapply for one file at a time. Undoing a creation deletes the file. Refresh if the current content, permissions or path no longer match. Other repository files are left alone.
- Versions live in the local Cete data directory and are removed when the corresponding message is cleared. Desktop portable backups exclude project bindings, session permissions, project conventions and file snapshots. Memories that applied to one project wait for you to choose where they apply after a restore.

## Work across directories

![Session folders in a room with a managed primary and an editable second folder](screenshots/session-folders.png)

For example, set your frontend repository as primary and add the backend repository with edit access. Type `@`, choose the backend folder and write “Update the login endpoint” to target it for one message. You can mention several folders. Agents prioritize explicit targets, then clear task context, and default to the primary folder. They ask if the target remains ambiguous. Mentions do not grant access.

Browsing a folder under **Files** keeps the same primary folder. Configure defaults for new sessions in **Room panel → Shared workspace** or **Agent page → Files and access**. Leave the primary blank to use a Cete-managed folder.

- Add up to 10 directories, using absolute or `~/` paths. Use physical paths without symbolic links. If a saved directory becomes unavailable, the panel shows why. Correct the path before starting a new task that needs it.
- Rooms use their own primary and additional directories. They do not inherit members’ DM directories. Configure those separately under **Agent page → Files and access**.

## Execution permissions

On the agent page, open **Files and access** to choose **Read-only**, **Always ask**, **Auto-edit** or **Full access** for each agent. Agents without a choice use the one under **Settings → Agent defaults**. Blocked tools always stay blocked.

Members share the room directory but keep their own permissions. For commands, web access and subagents, see [Desktop setup](../apps/desktop/README.md#commands-web-access-and-subagents).

## Troubleshooting

- **After an unexpected exit**, Cete shows how long the previous delivery is still held. Once that ends, it leaves the interrupted message for review and automatically sends only messages that have yet to start.
- **When an action is denied**, the message says why. If the target is outside the authorized folders, check the path, the workspace and the agent’s permission. If the system refused it, changing the agent does not help. On macOS check Files & Folders for Cete, and on Windows and Linux check directory access and read-only settings. Cete never raises permissions or retries on its own.
- **Test worker launch failures** can sometimes be diagnosed with `node --test --test-isolation=none` if the project runs plain `node --test` and the installed Node version supports it. Preserve the original test arguments and report this run separately from the default multiprocess test.
