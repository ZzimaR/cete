import { join } from 'node:path'
import { registerPlan } from '@cete/contracts/providers.ts'
import { planFor, type PlanId, type PlanManifest } from '@cete/contracts/plans.ts'
import type { PlanAction, PlanResult, PlanState } from '@cete/contracts/desktop.ts'
import type { Effort } from '@cete/contracts/reasoning.ts'
import type { Chunk, Input } from '@cete/core/runtime/model.ts'
import type { AcpHarnessSpec, groupAcpModels } from '../runtime/acp.ts'
import type { QuotaProvider } from './quota.ts'

export type PlanSession = { controller: AbortController; retryAt?: number }
export interface PlanHost {
  file: string
  development: boolean
  name: string
  open(url: string): Promise<void>
  seal(value: string): string | undefined
  decrypt(value: string): string
  group(rows: Parameters<typeof groupAcpModels>[0]): ReturnType<typeof groupAcpModels>
}
export interface PlanService {
  status(): PlanState
  manage(action: PlanAction): Promise<PlanResult>
  refreshModels(): Promise<boolean>
  access?(client: string, model: string): Promise<string | undefined>
  verifyActive?(): Promise<string>
  recordContextWindow?(model: string, size: number): boolean | Promise<boolean>
}
export interface PlanPackage {
  manifest: PlanManifest
  activate(host: PlanHost): PlanService
  quota: QuotaProvider
  harness?: AcpHarnessSpec
  transport?: {
    path: string
    checkSession(session: PlanSession): void
    stream(input: Input, model: string, send: (body: Record<string, unknown>) => Promise<Response>,
      parse: <T>(body: ReadableStream<Uint8Array>, raw: boolean) => AsyncIterable<T>,
      session: PlanSession, options: { effort?: Effort; fast?: boolean }): AsyncIterable<Chunk>
  }
}

const packages = new Map<string, PlanPackage>()
export const planPackage = (id: string) => packages.get(id)
export function detachPackage(id: string) { packages.delete(id) }

export function validate(pkg: PlanPackage, expected: string) {
  const { manifest, transport, harness, quota } = pkg
  if (!manifest || manifest.id !== expected || typeof pkg.activate !== 'function'
      || quota?.source !== manifest.quotaSource || typeof quota.read !== 'function'
      || (manifest.mode === 'account'
        ? !transport || harness || !/^\/[a-z0-9_/-]+$/.test(transport.path) || transport.path.startsWith('//')
        : transport || harness?.id !== expected || typeof harness.resolve !== 'function')) throw Error('Invalid plan package')
}

export function registerPackage(pkg: PlanPackage, expected: string) {
  validate(pkg, expected)
  if (!planFor(expected)) registerPlan(structuredClone(pkg.manifest))
  packages.set(expected, pkg)
}

export function planFile(profile: string, plan: PlanManifest) {
  const base = (plan.legacyProfile ? '' : 'plan-') + plan.id
  return join(profile, base + (plan.mode === 'account' ? '.enc' : '.json'))
}

export function planHost(id: PlanId, profile: string, host: Omit<PlanHost, 'file' | 'group'>, group: typeof groupAcpModels): PlanHost {
  const manifest = planFor(id)!
  const file = planFile(profile, manifest)
  return { ...host, file, group: rows => group(rows, id) }
}
