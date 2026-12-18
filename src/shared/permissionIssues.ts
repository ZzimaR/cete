import type { ToolStep } from './types.ts'

export const shellTools = ['bash', 'sh', 'zsh', 'shell', 'pwsh', 'powershell'] as const

export const permissionAdvice = {
  workspace: 'Windows 拒绝了 DSH 的目录授权，终端命令未启动。外置盘（如 D:/E:）目录通常缺少当前用户的「完全控制」权限；可为该目录补全权限、改用托管目录，或将执行权限切换为「自动审批」/「完全访问」。只需查询时可选「仅可查看」。',
  temp: 'Windows 拒绝了 DSH 的临时目录授权，终端命令未启动。请检查宿主临时目录的访问权限。',
  sandbox: 'DSH 沙箱阻止了文件操作。请核对目标路径、工作目录和智能体的执行权限。',
  spawn: '启动子进程被拒绝。请检查程序的执行权限和宿主限制，相关测试可能尚未运行。',
  system: '系统拒绝了这次操作。请检查文件或目录权限，调整智能体权限可能无法解决。',
}
export type PermissionIssue = keyof typeof permissionAdvice

export function permissionIssue(tool: string, detail: string): PermissionIssue | undefined {
  if (/APPROVAL_REJECTED|ApprovalError/i.test(detail)) return
  if (/FS_SANDBOX_DENIED|FS_WORKSPACE_DENIED|file access denied under (read-only|workspace-write) mode/i.test(detail)) return 'sandbox'
  if (shellTools.some(name => name === tool)) {
    if (/SetNamedSecurityInfoW/i.test(detail) && /(?:win32|error)\D*5\b/i.test(detail)) {
      return /windows-acl temp/i.test(detail) ? 'temp' : 'workspace'
    }
    if (/\bspawn(?:Sync)?\b[^\r\n]*?\b(?:EPERM|EACCES)\b/i.test(detail)) return 'spawn'
  }
  if (/\b(?:EACCES|EPERM|UnauthorizedAccessException)\b|permission denied|拒绝访问/i.test(detail)) return 'system'
}

interface BlockedOperation {
  tool: string
  issue: PermissionIssue
  teammateId?: string
}

export function lastBlockedOperation(steps: ToolStep[]): BlockedOperation | undefined {
  for (let i = steps.length - 1; i >= 0; i--) {
    const step = steps[i]!
    if (step.name === 'cete_dm') {
      const nested = step.subSteps && lastBlockedOperation(step.subSteps)
      if (nested) return { ...nested, teammateId: nested.teammateId ?? step.dmTargetId ?? '' }
      continue
    }
    if (step.status !== 'error') continue
    const issue = step.permissionIssue ?? permissionIssue(step.name, step.resultPreview ?? '')
    if (issue) return { tool: step.name, issue }
  }
}
