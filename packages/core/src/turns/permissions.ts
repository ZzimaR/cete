import { inspectPhysicalDirectory, type DirectoryIssue } from '../workspace-paths.ts'
import { AGENT_PERMISSION_PRESETS, type AgentPermissionPreset } from '@cete/contracts/types.ts'
import { CeteError, errorMessage } from '../errors.ts'
import { safeGetService, type Context } from '../services.ts'
import type { AgentHandle } from './protocol.ts'

type AgentSession = AgentHandle['agent']['session']

// Only DSH supplies sandbox metadata. Both hosts verify the applied preset.
interface PermissionPresets {
  readonly names: readonly string[]
  resolve?(name: string): { sandbox: string; approval: string }
  set(session: AgentSession, name: string): void
  current(session: AgentSession): string
}

interface SandboxPolicyService {
  registerWritableRoot?(session: AgentSession, directory: string): () => void
}

export type SkippedWritableRoot = DirectoryIssue & { dir: string }

export interface WritableRootsRegistration {
  supported: boolean
  registered: string[]
  skipped: SkippedWritableRoot[]
  dispose(): void
}

/**
 * Register additional working directories with DSH's native sandboxPolicy for a live session.
 * Matches DSH's `dsh-sandbox/roots.ts` contract: rejects missing, non-directory, and symlinked
 * paths rather than silently following symlinks whose target may change after configuration.
 */
export function registerAdditionalWritableRoots(
  ctx: Context,
  session: AgentSession,
  extraCwds: readonly string[],
): WritableRootsRegistration {
  const service = safeGetService<SandboxPolicyService>(ctx, 'sandboxPolicy')
  if (!session || typeof service?.registerWritableRoot !== 'function') {
    return { supported: false, registered: [], skipped: [], dispose() {} }
  }
  const disposers: Array<() => void> = []
  const registered: string[] = []
  const skipped: SkippedWritableRoot[] = []
  const seen = new Set<string>()
  const keyOf = (p: string) => (process.platform === 'win32' ? p.toLowerCase() : p)

  for (const dir of extraCwds) {
    const check = inspectPhysicalDirectory(dir)
    if (!check.ok) {
      skipped.push({
        dir,
        reason: check.reason,
        ...(check.physical ? { physical: check.physical } : {}),
        ...(check.detail ? { detail: check.detail } : {}),
      })
      continue
    }
    const key = keyOf(check.physical)
    if (seen.has(key)) continue
    seen.add(key)
    try {
      const off = service.registerWritableRoot(session, check.physical)
      if (typeof off === 'function') disposers.push(off)
      registered.push(check.physical)
    } catch (err) {
      skipped.push({ dir, reason: 'error', detail: errorMessage(err) })
    }
  }

  let disposed = false
  return {
    supported: true,
    registered,
    skipped,
    dispose() {
      if (disposed) return
      disposed = true
      for (let i = disposers.length - 1; i >= 0; i--) {
        try { disposers[i]!() } catch {}
      }
    },
  }
}

function availableService(ctx: Context, name: AgentPermissionPreset) {
  const service = safeGetService<PermissionPresets>(ctx, 'permissionPresets')
  try {
    if (!service?.names.includes(name) || typeof service.set !== 'function' || typeof service.current !== 'function') return
    // Desktop uses per-tool approvals and has no DSH sandbox to resolve.
    if (safeGetService(ctx, 'ceteDesktop') === true) return service
    const spec = service.resolve?.(name)
    const sandbox = name === 'auto' ? 'danger-full-access' : name
    const approval = name === 'danger-full-access' ? 'never' : 'ask'
    if (spec?.sandbox === sandbox && spec.approval === approval) return service
  } catch {
    // A profile or plugin may withdraw an option while the workbench is open.
  }
}

export function availablePermissionPresets(ctx: Context) {
  return AGENT_PERMISSION_PRESETS.filter(name => availableService(ctx, name))
}

export function applyAgentPermission(ctx: Context, session: AgentSession, name: AgentPermissionPreset) {
  const service = availableService(ctx, name)
  if (!session || !service) {
    throw new CeteError('当前 DSH 无法应用该智能体的执行权限，请检查插件或在智能体主页的「文件与权限」中重新选择。', 'CETE_AGENT_UNAVAILABLE')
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
