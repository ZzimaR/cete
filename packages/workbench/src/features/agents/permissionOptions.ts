import type { AgentPermissionPreset } from '@cete/contracts/types.ts'
import { localize } from '../../i18n/index.ts'

interface PermissionOption {
  title: string
  desc: string
  hint?: string
  tone: 'muted' | 'warn' | 'ok' | 'err'
  memberLabel?: string
  danger?: boolean
}

export const permissionOptions: Record<AgentPermissionPreset, PermissionOption> = localize({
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

export const permissionOptionOrder = Object.keys(permissionOptions) as AgentPermissionPreset[]
