import { grantsWrite, type DesktopPolicy } from '@cete/contracts/desktop.ts'
import type { ApprovalInput } from './files.ts'

/** Only built-in operations can run on a standing grant. Extensions and roster tools always ask. */
export function desktopApproval(policy: DesktopPolicy, request: Pick<ApprovalInput, 'kind' | 'tool'>) {
  if (request.tool.startsWith('ext_') || request.kind === 'roster') return 'ask'
  const automatic = policy === 'auto' || policy === 'danger-full-access'
  if (request.kind === 'web') return automatic ? 'allow' : 'ask'
  if (request.kind === 'create' || request.kind === 'edit') {
    if (!grantsWrite(policy)) return 'deny'
    return automatic ? 'allow' : 'ask'
  }
  if (request.kind === 'tool' && (request.tool === 'pwsh' || request.tool === 'bash')) {
    if (!grantsWrite(policy)) return 'deny'
    return policy === 'danger-full-access' ? 'allow' : 'ask'
  }
  return 'ask'
}

export function permissionHint(policy: DesktopPolicy, explore = false, webPolicy = policy) {
  const decision = (kind: ApprovalInput['kind'], tool: string) =>
    desktopApproval(kind === 'web' ? webPolicy : policy, { kind, tool })
  if (explore) return `[Desktop permissions] Read-only exploration. No writes, commands or extensions. Web tools: ${decision('web', 'web_search')}.`
  return `[Desktop permissions] Prefer read, list, glob and grep for inspection, write and edit for file changes, and web_search and web_fetch for public web access. When allowed, use these tools directly without requesting confirmation. Do not substitute shell scripts for these operations. File writes within writable roots: ${decision('edit', 'edit')}. Shell commands: ${decision('tool', 'bash')}, except those that only look at the workspace. Web tools: ${decision('web', 'web_search')}. Extensions and roster changes always require approval. Commands have no sandbox. Never use them to bypass folder or protected-file restrictions. Create a file only when the task calls for one, never to work out an answer.`
}
