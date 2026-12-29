import type { ToolStep } from './types.ts'

export const shellTools = ['bash', 'sh', 'zsh', 'shell', 'pwsh', 'powershell'] as const

export const permissionAdvice = {
  sandbox: '目标不在允许修改的文件夹里，或文件夹设为只读。请核对路径、工作目录和智能体的执行权限。',
  spawn: '启动子进程被拒绝。请检查程序的执行权限，相关测试可能尚未运行。',
  readonly: '文件系统为只读。请改用可写目录。',
  system: '系统拒绝了这次操作。请检查文件或目录权限，调整智能体权限可能无法解决。',
}
export type PermissionIssue = keyof typeof permissionAdvice

export function permissionIssue(tool: string, detail: string): PermissionIssue | undefined {
  if (/APPROVAL_REJECTED|ApprovalError/i.test(detail)) return
  if (/FS_SANDBOX_DENIED|FS_WORKSPACE_DENIED|file access denied under (read-only|workspace-write) mode/i.test(detail)) return 'sandbox'
  if (shellTools.some(name => name === tool) && /\bspawn(?:Sync)?\b[^\r\n]*?\b(?:EPERM|EACCES)\b/i.test(detail)) return 'spawn'
  if (/\bEROFS\b|read-only file system|只读文件系统/i.test(detail)) return 'readonly'
  if (/\b(?:EACCES|EPERM|UnauthorizedAccessException)\b|permission denied|operation not permitted|拒绝访问/i.test(detail)) return 'system'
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
    // Older messages can hold kinds that are no longer told apart.
    const saved = step.permissionIssue && (step.permissionIssue in permissionAdvice ? step.permissionIssue : 'system')
    const issue = saved ?? permissionIssue(step.name, step.resultPreview ?? '')
    if (issue) return { tool: step.name, issue }
  }
}
