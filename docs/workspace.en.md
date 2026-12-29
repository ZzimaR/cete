# Folders and permissions

[简体中文](workspace.md) · [User guide](guide.en.md) · [Memory](memory.en.md) · [Assignment and review](delivery.en.md) · [Folders and permissions](workspace.en.md)

Where agents work, what they can change and how to undo it.

[Projects](#rooms-projects-and-sessions) · [Undo](#review-files-and-undo-changes) · [Several folders](#work-across-directories) · [Permissions](#execution-permissions) · [Troubleshooting](#troubleshooting)

## Rooms, projects and sessions

- A **room** decides who does the work. Its members, collaboration mode and room agreement apply to all its projects.
- A **project** is a folder with its own conventions and the decisions that only matter there. One room can work on several projects, and several rooms or agents can share a project.
- A **session** is one conversation in a project. Sessions without a folder use the directory managed by Cete.

The sidebar follows these three levels. With a single project the project level is left out. **Groups** only tidy the sidebar on this computer. They do not affect members, files or memory.

1. Click the folder in the composer and choose **Open folder…**. Desktop opens the system picker. In DSH enter a path on the host. Opening a folder for the first time creates a project session for this agent or room. Existing conversations keep using the agent or room directory.
2. Switching projects resumes the latest unarchived session for that agent or room in the selected project. New conversations keep the current project. The **+** beside a project in the sidebar starts one there. Removing a recent project only tidies the menu. Its files, sessions and conventions stay. Choose **Managed workspace** for the Cete-managed directory.
3. To reference another repository in the same task, add it under **Extra** in a saved project session. The primary directory stays the same. Desktop treats additional folders as read-only.
4. The permission button changes the current session only. Desktop projects start read-only. In a direct chat choose **Always ask**, **Auto-edit** or **Full access**. Full access requires confirmation. Unsandboxed commands can reach outside the workspace. File tools stay restricted to authorized folders. DSH lists the presets available on the host. Chat mode has no file tools. Read-only agent restrictions still apply. New sessions and branches do not copy temporary permission increases.
5. Use **Project conventions** for up to 2,400 characters of build instructions, delivery formats or other notes. Every agent and room working in the project shares one copy. Clean sessions skip it. If an earlier version saved different notes for different agents, they are listed when you open it and you decide what to keep.
6. After renaming or moving the folder, choose **The folder has moved…** and pick its new location. Sessions, conventions and memories follow. No files are moved.

See [memories for one project](memory.en.md#memories-for-one-project) for how memory follows projects.

## Review files and undo changes

Click a file link such as `reports/result.csv` in a reply to preview the current file in the side panel. CSV previews show up to 250 rows and 50 columns. The change card below a reply opens the recorded diff and both versions. Expand the card to see more than three files.

- Capture covers supported file tools in the primary directory. Each UTF-8 version is limited to 256 KiB, with up to 64 files and 4 MiB of content per turn. Shell commands, binaries, links, suspected secrets and changes that cannot be fully compared are excluded from undo.
- Confirm undo or reapply for one file at a time. Undoing a creation deletes the file. Refresh if the current content, permissions or path no longer match. Other repository files are left alone.
- Versions live in the local Cete data directory and are removed when the corresponding message is cleared. Desktop portable backups exclude project bindings, session permissions, project conventions and file snapshots. Memories that applied to one project wait for you to choose where they apply after a restore.

## Work across directories

If your frontend and backend live in separate repositories, open **Room panel → Shared workspace** and select **Link directory** or **Change directory**. Set `~/work/frontend` as the primary directory and add `~/work/backend` as an additional directory. Save, then switch between directories under **Files** to browse and preview them. The agent still starts in the primary directory regardless of which one you view. Leave the primary directory blank to have Cete create a managed workspace on the first Agent run.

- Add up to 10 directories, one absolute path or `~/` path per line. Use physical paths without symbolic links. If a saved directory becomes unavailable, the panel shows why. Correct the path before starting a new task that needs it.
- Rooms use their own primary and additional directories. They do not inherit members’ DM directories. Configure those separately under **Agent page → Files and access**.
- In workspace-write mode, Cete requests write access to additional directories for the current session on supported DSH hosts. On Windows, these additional grants apply only to file tools. Shell commands remain subject to DSH process sandbox and approval rules.

## Execution permissions

For commands, web access and subagents on Desktop, see [Desktop setup](../apps/desktop/README.md#commands-web-access-and-subagents). The rest of this section is about the DSH plugin.

On the agent page, open **Files and access** to select a DSH preset for each native Agent. Existing agents follow DSH by default. The page lists supported read-only, workspace-write and full-access presets. Auto review appears only when its integration is active. Full access allows changes outside the workspace without DSH approval. Auto review uses a full-access sandbox with plugin-mediated approvals. Tool restrictions still apply.

Changes affect new sessions for that agent, including DMs, room turns, consultations and background tasks. Members share the room directory but retain individual permissions. If a selected preset becomes unavailable, Cete blocks execution until the integration returns or you select another option.

## Troubleshooting

- **After a host restart**, the workbench shows how long the previous delivery lease has left. If the original host renews it, the Stop control returns. If the lease expires, Cete leaves the interrupted message for review and automatically sends only messages that have yet to start.
- **Workspace permissions** reflect the DSH host OS. Windows may show a reminder for a non-system drive even when access works. Where supported, select **Switch to Auto** in the agent’s advanced settings and save to apply it. On macOS, check Files & Folders for the app launching DSH. On Linux, check directory access and read-only mounts. Auto cannot override OS permissions.
- **Shell startup failures** on Windows with `SetNamedSecurityInfoW (Win32 5)` indicate that DSH could not prepare directory permissions. File operations may still work. Expand the tool details to check the path. Select **Check permissions** and try **View only** for queries. For writes, check the Windows permissions of the workspace and temp folder, or use a managed workspace. In rooms, open **Room workspace** to check the shared path. Cete never raises permissions or retries the operation automatically. Switching to a managed workspace does not move existing files.
- **Test worker launch failures** can sometimes be diagnosed with `node --test --test-isolation=none` if the project runs plain `node --test` and the installed Node version supports it. Preserve the original test arguments and report this run separately from the default multiprocess test.
