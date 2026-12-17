import { realpathSync, statSync } from 'node:fs'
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

interface SandboxPolicyService {
  registerWritableRoot?(session: AgentSession, directory: string): () => void
}

export interface WritableRootsRegistration {
  supported: boolean
  registered: string[]
  skipped: Array<{ dir: string; reason: 'missing' | 'not_dir' | 'error' }>
  dispose(): void
}

const supported: AgentPermissionPreset[] = ['read-only', 'workspace-write', 'danger-full-access', 'auto']

export function supportsWritableRootRegistration(ctx: Context): boolean {
  const service = safeGetService<SandboxPolicyService>(ctx, 'sandboxPolicy')
  return typeof service?.registerWritableRoot === 'function'
}

/**
 * Register additional working directories with DSH's native sandboxPolicy for a live session.
 * DSH rejects missing, non-directory, and symlinked paths at execution time, so each entry
 * is verified as an existing directory and canonicalized via `realpathSync` before registration.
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
  const skipped: Array<{ dir: string; reason: 'missing' | 'not_dir' | 'error' }> = []
  const seen = new Set<string>()
  const keyOf = (p: string) => (process.platform === 'win32' ? p.toLowerCase() : p)

  for (const dir of extraCwds) {
    let st
    try {
      st = statSync(dir)
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | undefined)?.code
      skipped.push({ dir, reason: code === 'ENOENT' || code === 'ENOTDIR' ? 'missing' : 'error' })
      continue
    }
    if (!st.isDirectory()) {
      skipped.push({ dir, reason: 'not_dir' })
      continue
    }
    let realDir: string
    try {
      realDir = realpathSync(dir)
    } catch {
      skipped.push({ dir, reason: 'error' })
      continue
    }
    const key = keyOf(realDir)
    if (seen.has(key)) continue
    seen.add(key)
    try {
      const off = service.registerWritableRoot(session, realDir)
      if (typeof off === 'function') disposers.push(off)
      registered.push(realDir)
    } catch {
      skipped.push({ dir, reason: 'error' })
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
