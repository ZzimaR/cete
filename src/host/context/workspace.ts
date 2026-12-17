import type { AgentPermissionPreset, BotRecord } from '../../shared/types.ts'
import { type CeteStore, normalizeAndValidateCwd, normalizeAndValidateExtraCwds } from '../store.ts'
import type { SkippedWritableRoot, WritableRootsRegistration } from '../turns/permissions.ts'

export function resolveWorkingDirectory(store: CeteStore, speaker: BotRecord, room?: BotRecord): {
  cwd: string
  extraCwds: string[]
  isRoomShared: boolean
} {
  if (room) {
    const explicitRoomCwd = normalizeAndValidateCwd(room.cwd)
    const cwd = explicitRoomCwd ?? store.ensureManagedWorkspaceDir('room', room.id)
    const extraCwds = normalizeAndValidateExtraCwds(room.extraCwds, cwd)
    return { cwd, extraCwds, isRoomShared: true }
  }
  const explicitBotCwd = normalizeAndValidateCwd(speaker.cwd)
  const cwd = explicitBotCwd ?? store.ensureManagedWorkspaceDir('bot', speaker.id)
  const extraCwds = normalizeAndValidateExtraCwds(speaker.extraCwds, cwd)
  return { cwd, extraCwds, isRoomShared: false }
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
  } else {
    lines.push('Use native DSH tools subject to DSH\'s native approval policy. This working directory is a default path, not a security sandbox.')
  }
  return lines.join('\n')
}
