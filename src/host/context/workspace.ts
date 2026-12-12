import type { BotRecord } from '../../shared/types.ts'
import { type CeteStore, normalizeAndValidateCwd } from '../store.ts'

export function resolveWorkingDirectory(store: CeteStore, speaker: BotRecord, room?: BotRecord): { cwd: string; isRoomShared: boolean } {
  if (room) {
    const explicitRoomCwd = normalizeAndValidateCwd(room.cwd)
    if (explicitRoomCwd) return { cwd: explicitRoomCwd, isRoomShared: true }
    return { cwd: store.ensureManagedWorkspaceDir('room', room.id), isRoomShared: true }
  }
  const explicitBotCwd = normalizeAndValidateCwd(speaker.cwd)
  if (explicitBotCwd) return { cwd: explicitBotCwd, isRoomShared: false }
  return { cwd: store.ensureManagedWorkspaceDir('bot', speaker.id), isRoomShared: false }
}

export function buildWorkspaceHint(cwd: string, isRoomShared: boolean): string {
  const scope = isRoomShared ? 'shared room working directory' : 'working directory'
  return `\n\n[Working Directory]\nActive ${scope}: ${cwd}\nUse native DSH tools subject to DSH's native approval policy. This working directory is a default path, not a security sandbox.`
}
