import type { AgentPermissionPreset, ToolStep, WorkspaceHost } from './types.ts'

export const workspaceAdvice = new Map([
  ['win32', '工作区内修改模式下，Windows 可能拒绝 DSH 为终端授予目录权限。若授权失败，请检查目录访问控制或改用托管目录。'],
  ['darwin', '若桌面、文稿或下载目录访问受限，请在 Mac「系统设置 → 隐私与安全性 → 文件与文件夹」检查启动 DSH 的应用，并核对工作区范围。'],
  ['linux', '若无法写入，请检查运行 DSH 的用户能否进入并写入目录、挂载是否只读，以及目标是否在沙箱可写范围内。'],
])

// This only decides which help to expand. A drive letter cannot establish ACL access.
export function showWindowsGrantHint(host: WorkspaceHost, paths: string[], permission?: AgentPermissionPreset | '') {
  const drive = host.systemDrive?.toUpperCase()
  if (host.platform !== 'win32' || !drive || (permission && permission !== 'workspace-write')) return false
  return paths.some(path => /^[a-z]:[\\/]/i.test(path) && path.slice(0, 2).toUpperCase() !== drive)
}

export const shellTools = ['bash', 'sh', 'zsh', 'shell', 'pwsh', 'powershell'] as const

export const permissionAdvice = {
  workspace: 'Windows 拒绝了 DSH 的目录授权，终端命令未启动。请检查工作目录权限或使用托管目录。只需查询时可选「仅可查看」。',
  temp: 'Windows 拒绝了 DSH 的临时目录授权，终端命令未启动。请检查宿主临时目录的访问权限。',
  sandbox: 'DSH 沙箱阻止了文件操作。请核对目标路径、工作目录和智能体的执行权限。',
  spawn: '启动子进程被拒绝。请检查程序的执行权限和宿主限制，相关测试可能尚未运行。',
  readonly: '文件系统为只读。请改用可写目录，或检查宿主挂载和沙箱的写入范围。',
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
    const issue = step.permissionIssue ?? permissionIssue(step.name, step.resultPreview ?? '')
    if (issue) return { tool: step.name, issue }
  }
}
