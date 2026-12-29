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

export function permissionHint(policy: DesktopPolicy, explore = false) {
  const decision = (kind: ApprovalInput['kind'], tool: string) =>
    desktopApproval(policy, { kind, tool })
  if (explore) return `[Desktop permissions] Read-only exploration. No writes, commands or extensions. Web tools: ${decision('web', 'web_search')}.`
  return `[Desktop permissions] File writes within writable roots: ${decision('edit', 'edit')}. Shell commands: ${decision('tool', 'bash')}. Web tools: ${decision('web', 'web_search')}. Extensions and roster changes always require approval. Commands have no sandbox. Never use them to bypass folder or protected-file restrictions.`
}

/** Translate a single literal operand into a file operation. Never run matched input in a shell. */
export function inspection(command: string, shell: 'bash' | 'pwsh') {
  if (/[\r\n;&|<>$`*?\[\]{}()~%]/.test(command)) return
  const input = command.trim()
  const read = shell === 'pwsh'
    ? /^(?:Get-Content|cat|gc|type)\s+(?:(?:-Raw|-Encoding\s+utf8|-LiteralPath|-Path)\s+)*(.+)$/i.exec(input)
    : /^cat\s+(?:--\s+)?(.+)$/.exec(input)
  const list = shell === 'pwsh'
    ? /^(?:Get-ChildItem|ls|gci|dir)(?:\s+(?:(?:-Name|-LiteralPath|-Path)\s+)*(.+))?$/i.exec(input)
    : /^ls(?:\s+(?:--\s+)?(.+))?$/.exec(input)
  if (!read && !list) return
  const operand = read?.[1] ?? list?.[1] ?? '.'
  const path = /^(?:"([^"']+)"|'([^"']+)'|([^\s"']+))$/.exec(operand)?.slice(1).find(Boolean)
  if (!path || path.startsWith('-') || path.includes(',') || (shell === 'bash' && path.includes('\\'))) return
  return { tool: read ? 'read' : 'list', path } as const
}
