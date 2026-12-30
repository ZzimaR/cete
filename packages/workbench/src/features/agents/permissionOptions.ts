import { defaultDesktopPolicy, type StandingPolicy } from '@cete/contracts/desktop.ts'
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

/** The session choice that means the same as the agent's own setting, when there is one. */
export function defaultPermission(bot: PublicBotRecord, standing: StandingPolicy): AgentPermissionPreset | undefined {
  if (bot.kind === 'room') return
  if (bot.permissionPreset === 'read-only') return bot.permissionPreset
  const { writable, total } = folderAccess(bot)
  return writable === 0 ? 'read-only' : writable === total ? bot.permissionPreset ?? standing : undefined
}

function folderAccess(bot: PublicBotRecord) {
  const folders = [bot.cwd, ...(bot.extraCwds ?? [])]
  const permitted = initialWriteCwds(bot)
  return { writable: folders.filter(path => !path || permitted.includes(path)).length, total: folders.length }
}

export function permissionSummary(bot: PublicBotRecord, standing: StandingPolicy) {
  if (bot.kind === 'room') return t("群聊权限")
  if (bot.mode === 'chat') return t("仅对话")
  if (bot.permissionPreset === 'read-only') return t("只读")
  const { writable, total } = folderAccess(bot)
  const label = permissionOptions[bot.permissionPreset ?? standing].title
  return writable === 0 ? t("只读") : writable === total ? label : [t("按目录授权"), label].join(' · ')
}
