import type { AgentPermissionPreset, BotRecord } from '../../shared/types.ts'
import { type CeteStore, normalizeAndValidateCwd, normalizeAndValidateExtraCwds } from '../store.ts'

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

export function buildWorkspaceHint(
  cwd: string,
  isRoomShared: boolean,
  extraCwds: string[] = [],
  permissionPreset?: AgentPermissionPreset,
): string {
  const scope = isRoomShared ? 'shared room working directory' : 'working directory'
  const lines = [
    `\n\n[Working Directory]`,
    `Active primary ${scope}: ${cwd}`,
  ]
  if (extraCwds.length > 0) {
    lines.push(`Additional authorized ${scope} paths:`)
    for (const dir of extraCwds) lines.push(`- ${dir}`)
    if (permissionPreset === 'read-only') {
      lines.push('Permission policy: read-only across all configured directories. Do not modify files.')
    } else if (permissionPreset === 'danger-full-access') {
      lines.push('Permission policy: full access enabled. Prefer staying within the configured directories unless asked otherwise.')
    } else {
      lines.push('Permission policy: file mutations are restricted to the configured working directories above and remain subject to DSH native sandbox/approval rules (under workspace-write mode, DSH may require approval or deny writes outside the primary directory).')
    }
  } else {
    lines.push('Use native DSH tools subject to DSH\'s native approval policy. This working directory is a default path, not a security sandbox.')
  }
  return lines.join('\n')
}
