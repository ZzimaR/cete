import type { Context } from '@deepseek-ai/cordis'
import type { AgentHandle } from '@deepseek-ai/dsh-agent'
import type { AgentPermissionPreset } from '../../shared/types.ts'
import { CeteError } from '../errors.ts'
import { safeGetService } from '../services.ts'

type AgentSession = AgentHandle['agent']['session']

// Optional DSH service. Only advertise presets matching the semantics shown in the editor.
interface PermissionPresets {
  readonly names: readonly string[]
  resolve(name: string): { sandbox: string; approval: string }
  set(session: AgentSession, name: string): void
  current(session: AgentSession): string
}

const supported: AgentPermissionPreset[] = ['read-only', 'workspace-write', 'danger-full-access', 'auto']

function availableService(ctx: Context, name: AgentPermissionPreset) {
  const service = safeGetService<PermissionPresets>(ctx, 'permissionPresets')
  try {
    if (!service?.names.includes(name) || typeof service.set !== 'function' || typeof service.current !== 'function') return
    const spec = service.resolve(name)
    const sandbox = name === 'auto' ? 'danger-full-access' : name
    const approval = name === 'danger-full-access' ? 'never' : 'ask'
    if (spec.sandbox === sandbox && spec.approval === approval) return service
  } catch {
    // A profile or plugin may withdraw an option while the workbench is open.
  }
}

export function availablePermissionPresets(ctx: Context) {
  return supported.filter(name => availableService(ctx, name))
}

export function applyAgentPermission(ctx: Context, session: AgentSession, name: AgentPermissionPreset) {
  const service = availableService(ctx, name)
  if (!session || !service) {
    throw new CeteError('当前 DSH 无法应用该智能体的执行权限，请检查插件或在高级设置中重新选择。', 'CETE_AGENT_UNAVAILABLE')
  }
  // Use the canonical setter so Auto admission, approval policy and session events stay in DSH.
  try {
    service.set(session, name)
    if (service.current(session) === name) return
  } catch {
    // Never start the turn with a fallback policy.
  }
  throw new CeteError('DSH 未确认该智能体的执行权限，本次任务未启动。', 'CETE_AGENT_UNAVAILABLE')
}
