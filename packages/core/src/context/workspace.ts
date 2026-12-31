import { sessionWorkspace } from '@cete/contracts/sessions/workspace.ts'
import type { SessionRecord } from '@cete/contracts/sessions/catalog.ts'
import { inspectPhysicalDirectory } from '../workspace-paths.ts'
import { CeteError } from '../errors.ts'
import { realpathSync } from 'node:fs'
import type { AgentPermissionPreset, BotRecord } from '@cete/contracts/types.ts'
import { type CeteStore, normalizeAndValidateCwd, normalizeExtraCwds } from '../store.ts'

export function resolveWorkingDirectory(store: CeteStore, speaker: BotRecord, room?: BotRecord, session?: SessionRecord): {
  cwd: string
  extraCwds: string[]
  isRoomShared: boolean
} {
  const owner = room ?? speaker
  const folder = sessionWorkspace(owner, session)
  if ((session?.workspace || session?.project) && [folder.cwd, ...folder.extraCwds].some(path => path && !inspectPhysicalDirectory(path).ok)) {
    throw new CeteError('项目文件夹已不可用，请重新选择。', 'CETE_INVALID_ARGS')
  }
  const cwd = normalizeAndValidateCwd(folder.cwd) ??
    store.physicalWorkspacePath(store.ensureManagedWorkspaceDir(owner.kind, owner.id))
  return { cwd, extraCwds: normalizeExtraCwds(folder.extraCwds, cwd), isRoomShared: Boolean(room) }
}

/**
 * Single source of truth for effective execution permission in a session.
 * - Plan mode and inspect-only review tasks are always read-only.
 * - In a room session, `session.permission === 'read-only'` freezes the entire room;
 *   otherwise each member uses `session.memberPermissions[speaker.id]` or falls back to its own `permissionPreset`.
 * - In a direct chat session, `session.permission` overrides the agent's default for this session.
 * Returning `undefined` defers to the desktop standing default policy (`auto` or `workspace-write`).
 */
export function resolveEffectivePermission(
  speaker: Pick<BotRecord, 'id' | 'permissionPreset'>,
  session?: Pick<SessionRecord, 'permission' | 'memberPermissions' | 'planMode'>,
  isRoom = false,
  inspectOnly = false,
): AgentPermissionPreset | undefined {
  if (session?.planMode || inspectOnly) return 'read-only'
  if (isRoom) {
    if (session?.permission === 'read-only') return 'read-only'
    return session?.memberPermissions?.[speaker.id] ?? speaker.permissionPreset
  }
  return session?.permission ?? speaker.permissionPreset
}

function permissionSnapshot(record?: BotRecord) {
  return record && JSON.stringify([
    record.id, record.createdAtMs, record.mode, record.permissionPreset, record.deniedTools,
    record.cwd, record.extraCwds, record.workspaceWriteCwds, record.memberIds,
  ])
}

/** A folder grant never overrides read-only member, review or plan restrictions. */
export function folderGrants(store: CeteStore, workspace: ReturnType<typeof resolveWorkingDirectory>,
  speaker: BotRecord, room?: BotRecord, inspectOnly?: boolean, session?: SessionRecord) {
  const owner = room ?? speaker
  const rolePolicy = permissionSnapshot(speaker)
  const roomPolicy = permissionSnapshot(room)
  // Another member changing permissions does not revoke this speaker's pending operation.
  const access = (row: SessionRecord) => JSON.stringify([
    row.project, row.workspace, row.extraCwds, row.permission, room && row.memberPermissions?.[speaker.id], row.planMode, row.archivedAtMs,
  ])
  const effective = resolveEffectivePermission(speaker, session, Boolean(room), inspectOnly)
  const folders = sessionWorkspace(owner, session)
  const managed = !folders.cwd
  const writeCwds = effective === 'read-only' ? [] : managed ? [workspace.cwd, ...folders.writeCwds] : folders.writeCwds
  return {
    permission: writeCwds.length ? effective : 'read-only' as const,
    // Read-only folders restrict local changes, not an Auto member's public web searches.
    webPermission: effective ?? 'default' as const,
    role: speaker.name, roleId: speaker.id, room: room?.name, managed, cwd: workspace.cwd,
    extraCwds: workspace.extraCwds,
    writeCwds,
    // A message also updates updatedAtMs. Only permission changes invalidate the running turn.
    current: () => permissionSnapshot(store.getBot(speaker.id)) === rolePolicy &&
      (!room || permissionSnapshot(store.getBot(room.id)) === roomPolicy) &&
      (!session || access(store.getSession(session.targetId, session.id)) === access(session)),
  }
}

export function reviewWorkspace(store: CeteStore, owner: BotRecord, room: BotRecord, id?: string): string {
  return realpathSync.native(resolveWorkingDirectory(store, owner, room, id ? store.getSession(room.id, id) : undefined).cwd)
}
