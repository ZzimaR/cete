import { defaultDesktopPolicy, type StandingPolicy } from '@cete/contracts/desktop.ts'
import { isAgentPermissionPreset, type AgentPermissionPreset, type PublicBotRecord } from '@cete/contracts/types.ts'
import { localize, t } from '../../i18n/index.ts'
import { useDesktopSettings } from '../settings/useDesktopSettings.ts'

interface PermissionOption {
  title: string
  desc: string
  hint?: string
  tone: 'muted' | 'warn' | 'ok' | 'err'
  memberLabel?: string
  danger?: boolean
}

const hostOptions: Record<AgentPermissionPreset, PermissionOption> = localize({
  'read-only': {
    title: '仅可查看', desc: '只读文件与检索，不可修改文件', tone: 'muted', memberLabel: '仅查看',
    hint: 'DSH 沙箱默认禁止修改文件。仍可读取系统允许访问的文件。',
  },
  'workspace-write': {
    title: '工作区内修改', desc: '受系统沙箱保护，仅限工作目录内修改', tone: 'warn', memberLabel: '工作区',
    hint: '可在当前工作区和 DSH 允许的目录内修改文件。群聊使用群工作目录。',
  },
  auto: {
    title: '自动审批', desc: '使用完全访问沙箱，由 DSH 自动审查插件处理审批。', tone: 'ok',
  },
  'danger-full-access': {
    title: '完全访问', desc: '跳过沙箱与审批，仅用于高度可信任务', tone: 'err', danger: true,
    hint: '允许在系统权限范围内修改工作区外的文件，DSH 不再请求审批。仅用于可信任务。',
  },
})

const desktopOptions: Record<AgentPermissionPreset, PermissionOption> = localize({
  'read-only': {
    title: '只读', desc: '可查看和搜索文件，联网前询问。', tone: 'muted',
  },
  'workspace-write': {
    title: '每次询问', desc: '查看免问，修改文件、运行命令和联网前询问。', tone: 'warn',
  },
  auto: {
    title: '自动改文件', desc: '查看、改授权目录内的文件和联网免问，其他命令先询问。', tone: 'ok',
  },
  'danger-full-access': {
    title: '完全放行', desc: '文件、命令和联网免问。命令没有沙箱。', tone: 'err', danger: true,
  },
})

export const permissionOptions = (desktop: boolean) => desktop ? desktopOptions : hostOptions
export const permissionOptionOrder = Object.keys(hostOptions) as AgentPermissionPreset[]

export function initialWriteCwds(record?: PublicBotRecord | null) {
  return record?.workspaceWriteCwds ?? (record?.cwd ? [record.cwd] : [])
}

/** What agents without a permission of their own follow. */
export const useStandingPolicy = () => useDesktopSettings().settings?.defaultPermission ?? defaultDesktopPolicy

/** The session choice that means the same as the agent's own setting, when there is one. */
export function defaultPermission(bot: PublicBotRecord, standing: StandingPolicy): AgentPermissionPreset | undefined {
  if (bot.kind === 'room') return
  if (!window.ceteDesktop || bot.permissionPreset === 'read-only') return bot.permissionPreset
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
  if (window.ceteDesktop) {
    const { writable, total } = folderAccess(bot)
    const label = permissionOptions(true)[bot.permissionPreset ?? standing].title
    return writable === 0 ? t("只读") : writable === total ? label : [t("按目录授权"), label].join(' · ')
  }
  return isAgentPermissionPreset(bot.permissionPreset) ? permissionOptions(false)[bot.permissionPreset].title : t("默认权限")
}
