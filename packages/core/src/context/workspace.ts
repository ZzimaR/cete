import { grantsWrite } from '@cete/contracts/desktop.ts'
import type { SessionRecord } from '@cete/contracts/sessions/catalog.ts'
import { inspectPhysicalDirectory } from '../workspace-paths.ts'
import { CeteError } from '../errors.ts'
import { realpathSync } from 'node:fs'
import type { AgentPermissionPreset, BotRecord } from '@cete/contracts/types.ts'
import { type CeteStore, normalizeAndValidateCwd, normalizeExtraCwds } from '../store.ts'
import type { SkippedWritableRoot, WritableRootsRegistration } from '../turns/permissions.ts'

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
export function desktopFolderGrants(store: CeteStore, workspace: ReturnType<typeof resolveWorkingDirectory>,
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

function formatSkippedReason(item: SkippedWritableRoot): string {
  if (item.reason === 'missing') return 'directory does not exist'
  if (item.reason === 'not_dir') return 'path is not a directory'
  if (item.reason === 'symlink') {
    return item.physical
      ? `symlinked directory rejected (use physical path: ${item.physical})`
      : 'symlinked directory rejected'
  }
  return item.detail ? `registration failed (${item.detail})` : 'registration failed'
}

export function buildWorkspaceHint(
  cwd: string,
  isRoomShared: boolean,
  extraCwds: string[] = [],
  permissionPreset?: AgentPermissionPreset,
  registration?: Pick<WritableRootsRegistration, 'supported' | 'registered' | 'skipped'>,
): string {
  const scope = isRoomShared ? 'shared room working directory' : 'working directory'
  const lines = [
    `\n\n[Working Directory]`,
    `Active primary ${scope}: ${cwd}`,
  ]
  if (extraCwds.length > 0) {
    lines.push(`Configured additional ${scope} paths:`)
    for (const dir of extraCwds) lines.push(`- ${dir}`)

    if (permissionPreset === 'read-only') {
      lines.push('Permission policy: DSH read-only sandbox across all configured directories. Do not modify files.')
    } else if (permissionPreset === 'danger-full-access') {
      lines.push('Permission policy: full access enabled. Prefer staying within the configured directories unless asked otherwise.')
    } else if (permissionPreset === 'auto') {
      lines.push('Permission policy: DSH auto-review mode. Cete restricts native file-tool writes to the configured physical directories above; shell commands and final execution remain governed by DSH auto-review.')
    } else if (registration?.supported) {
      if (registration.registered.length > 0) {
        lines.push(`DSH writable roots registered for this session: ${registration.registered.join(', ')} (on Windows, shell processes still inherit only the primary directory while file tools honor additional roots).`)
      } else {
        lines.push('DSH writable roots registered for this session: none (all additional directories were skipped; writes outside the primary directory will be blocked by DSH workspace-write mode).')
      }
      if (registration.skipped.length > 0) {
        lines.push('Additional directories NOT registered with DSH:')
        for (const item of registration.skipped) {
          lines.push(`- ${item.dir}: ${formatSkippedReason(item)}`)
        }
      }
      lines.push('Cete restricts file-tool writes to the active physical directories above; all operations remain subject to DSH native sandbox and approval rules.')
    } else {
      lines.push('Permission policy: this host did not expose native multi-root sandbox registration, so DSH workspace-write mode may still restrict writes outside the primary directory. Cete restricts file-tool writes to the configured physical directories above.')
    }
  } else if (permissionPreset === 'read-only') {
    lines.push('Permission policy: read-only. Do not modify files.')
  } else {
    lines.push('Use native DSH tools subject to DSH\'s native approval policy. This working directory is a default path, not a security sandbox.')
  }
  return lines.join('\n')
}
