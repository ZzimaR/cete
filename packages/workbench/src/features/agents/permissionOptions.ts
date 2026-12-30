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
    title: '只读', desc: '可查看和搜索文件，联网前询问。', tone: 'muted',
  },
  'workspace-write': {
    title: '每次询问', desc: '查看免问，修改文件、运行命令和联网前询问。', tone: 'ok',
  },
  auto: {
    title: '自动改文件', desc: '查看、改授权目录内的文件和联网免问，其他命令先询问。', tone: 'warn',
  },
  'danger-full-access': {
    title: '完全放行', desc: '文件、命令和联网免问。命令没有沙箱。', tone: 'err', danger: true,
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

/** The agent's own default permission preset. */
export function defaultPermission(bot: PublicBotRecord, standing: StandingPolicy): AgentPermissionPreset | undefined {
  if (bot.kind === 'room') return
  return bot.permissionPreset ?? standing
}

export function permissionSummary(bot: PublicBotRecord, standing: StandingPolicy) {
  if (bot.kind === 'room') return t("成员权限")
  if (bot.mode === 'chat') return t("仅对话")
  return permissionOptions[bot.permissionPreset ?? standing].title
}
