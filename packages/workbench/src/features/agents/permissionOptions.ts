import { defaultDesktopPolicy, type StandingPolicy } from '@cete/contracts/desktop.ts'
import type { SessionAccess } from '@cete/contracts/sessions/catalog.ts'
import type { AgentPermissionPreset, PublicBotRecord } from '@cete/contracts/types.ts'
import { localize, t } from '../../i18n/index.ts'
import { useDesktopSettings } from '../settings/useDesktopSettings.ts'

interface PermissionOption {
  title: string
  desc: string
  tone: 'muted' | 'warn' | 'ok' | 'err'
  danger?: boolean
}

export const permissionOptions: Record<AgentPermissionPreset, PermissionOption> = localize({
  'read-only': {
    title: 'Read-only', desc: 'Read and search files. Ask before going online.', tone: 'muted',
  },
  'workspace-write': {
    title: 'Always ask', desc: 'Look freely. Ask before edits, commands and web access.', tone: 'ok',
  },
  auto: {
    title: 'Auto-edit', desc: 'Agents can inspect files, edit in writable folders and go online without asking. Other commands require approval.', tone: 'warn',
  },
  'danger-full-access': {
    title: 'Full access', desc: 'Allow edits, commands and web access. Commands are unsandboxed.', tone: 'err', danger: true,
  },
})

export function initialWriteCwds(record?: PublicBotRecord | null) {
  return record?.workspaceWriteCwds ?? (record?.cwd ? [record.cwd] : [])
}

/** What agents without a permission of their own follow. */
export const useStandingPolicy = () => useDesktopSettings().settings?.defaultPermission ?? defaultDesktopPolicy

/** The effective permission for a single agent in a direct chat or room session. */
export function effectiveMemberPermission(
  member: Pick<PublicBotRecord, 'id' | 'permissionPreset'>,
  session: Pick<SessionAccess, 'permission' | 'memberPermissions'> | undefined,
  standing: StandingPolicy,
  isRoom: boolean,
): AgentPermissionPreset {
  if (isRoom) {
    if (session?.permission === 'read-only') return 'read-only'
    return session?.memberPermissions?.[member.id] ?? member.permissionPreset ?? standing
  }
  return session?.permission ?? member.permissionPreset ?? standing
}

/** Store only deviations from the member's standing policy. */
export function memberPermissionChange(overrides: SessionAccess['memberPermissions'], member: PublicBotRecord,
  preset: AgentPermissionPreset, standing: StandingPolicy) {
  const next = { ...overrides }
  if (preset === (member.permissionPreset ?? standing)) delete next[member.id]
  else next[member.id] = preset
  return next
}

/** The agent's own default permission preset. */
export function defaultPermission(bot: PublicBotRecord, standing: StandingPolicy): AgentPermissionPreset | undefined {
  if (bot.kind === 'room') return
  return bot.permissionPreset ?? standing
}

export function permissionSummary(bot: PublicBotRecord, standing: StandingPolicy) {
  if (bot.kind === 'room') return t("Member permissions")
  if (bot.mode === 'chat') return t("Chat only")
  return permissionOptions[bot.permissionPreset ?? standing].title
}
