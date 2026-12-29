import { grantsWrite } from '@cete/contracts/desktop.ts'
import type { SessionRecord } from '@cete/contracts/sessions/catalog.ts'
import { inspectPhysicalDirectory } from '../workspace-paths.ts'
import { CeteError } from '../errors.ts'
import { realpathSync } from 'node:fs'
import type { BotRecord } from '@cete/contracts/types.ts'
import { type CeteStore, normalizeAndValidateCwd, normalizeExtraCwds } from '../store.ts'

export function resolveWorkingDirectory(store: CeteStore, speaker: BotRecord, room?: BotRecord, session?: SessionRecord): {
  cwd: string
  extraCwds: string[]
  isRoomShared: boolean
} {
  const owner = room ?? speaker
  const folder = session?.project ?? owner
  if (session?.project && [folder.cwd, ...(folder.extraCwds ?? [])].some(path => path && !inspectPhysicalDirectory(path).ok)) {
    throw new CeteError('项目文件夹已不可用，请重新选择。', 'CETE_INVALID_ARGS')
  }
  const cwd = normalizeAndValidateCwd(folder.cwd) ?? store.ensureManagedWorkspaceDir(room ? 'room' : 'bot', owner.id)
  return { cwd, extraCwds: normalizeExtraCwds(folder.extraCwds, cwd), isRoomShared: Boolean(room) }
}

function permissionSnapshot(record?: BotRecord) {
  return record && JSON.stringify([
    record.id, record.createdAtMs, record.mode, record.permissionPreset, record.deniedTools,
    record.cwd, record.extraCwds, record.workspaceWriteCwds, record.memberIds,
  ])
}

/** Room turns use the room's grant set. A role-wide read-only policy always wins. */
export function folderGrants(store: CeteStore, workspace: ReturnType<typeof resolveWorkingDirectory>,
  speaker: BotRecord, room?: BotRecord, inspectOnly?: boolean, session?: SessionRecord) {
  const owner = room ?? speaker
  const rolePolicy = permissionSnapshot(speaker)
  const roomPolicy = permissionSnapshot(room)
  const access = (row: SessionRecord) => JSON.stringify([row.project, row.permission, row.planMode, row.archivedAtMs])
  const permitted = session?.project
    ? grantsWrite(session.permission) ? [workspace.cwd] : []
    : grantsWrite(session?.permission) && !room ? [workspace.cwd]
    : owner.cwd ? owner.workspaceWriteCwds ?? [workspace.cwd]
    : [workspace.cwd, ...(owner.workspaceWriteCwds ?? [])]
  return {
    role: speaker.name, roleId: speaker.id, room: room?.name, managed: !(session?.project ?? owner).cwd,
    extraCwds: workspace.extraCwds,
    writeCwds: session?.planMode || session?.permission === 'read-only' || speaker.permissionPreset === 'read-only' || inspectOnly ? [] : permitted,
    // A message also updates updatedAtMs. Only permission changes invalidate the running turn.
    current: () => permissionSnapshot(store.getBot(speaker.id)) === rolePolicy &&
      (!room || permissionSnapshot(store.getBot(room.id)) === roomPolicy) &&
      (!session || access(store.getSession(session.targetId, session.id)) === access(session)),
  }
}

export function reviewWorkspace(store: CeteStore, owner: BotRecord, room: BotRecord, id?: string): string {
  return realpathSync.native(resolveWorkingDirectory(store, owner, room, id ? store.getSession(room.id, id) : undefined).cwd)
}
