import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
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
  recordContextWindow?(model: string, size: number): boolean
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

const loaders = new Map<string, () => PlanPackage>()
export function planPackage(id: string) { return loaders.get(id)?.() }

function validate(pkg: PlanPackage, expected: string) {
  const { manifest, transport, harness, quota } = pkg
  if (!manifest || manifest.id !== expected || typeof pkg.activate !== 'function'
      || quota?.source !== manifest.quotaSource || typeof quota.read !== 'function'
      || (manifest.mode === 'account'
        ? !transport || harness || !/^\/[a-z0-9_/-]+$/.test(transport.path) || transport.path.startsWith('//')
        : transport || harness?.id !== expected || typeof harness.resolve !== 'function')) throw Error('Invalid plan package')
}

export function registerPackage(pkg: PlanPackage, expected: string) {
  validate(pkg, expected)
  registerPlan(structuredClone(pkg.manifest))
  loaders.set(expected, () => pkg)
}

function readPackageFile(path: string, limit: number) {
  const stat = lstatSync(path)
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > limit) throw Error('Invalid package file')
  return readFileSync(path)
}

/** Installation files have the same trust level as the application. Never load modules from
 * a profile, workspace, market index, environment variable or renderer-supplied path. */
export function loadInstallation() {
  const base = /app\.asar(?:\.unpacked)?$/.test(__dirname) ? process.resourcesPath : __dirname
  discoverPackages(join(base, 'cete-plans'))
}

export function discoverPackages(root: string) {
  if (!existsSync(root) || !lstatSync(root).isDirectory()) return
  const load = createRequire(join(root, 'index.cjs'))
  for (const item of readdirSync(root, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (!item.isFile() || !/^[a-z][a-z0-9_]{0,31}\.json$/.test(item.name)) continue
    const id = item.name.slice(0, -5)
    try {
      const raw = readPackageFile(join(root, item.name), 256 * 1024)
      const { manifest, sha256 } = JSON.parse(raw.toString('utf8'))
      if (manifest.id !== id || !/^[a-f0-9]{64}$/.test(sha256)) throw Error('Invalid package metadata')
      registerPlan(manifest)
      let cached: PlanPackage | undefined
      loaders.set(id, () => {
        if (cached) return cached
        const path = join(root, id + '.cjs')
        const bytes = readPackageFile(path, 4 * 1024 * 1024)
        if (createHash('sha256').update(bytes).digest('hex') !== sha256) throw Error('Package checksum mismatch')
        const pkg = load(path)
        validate(pkg, id)
        if (!isDeepStrictEqual(manifest, pkg.manifest)) throw Error('Package metadata mismatch')
        return cached = pkg
      })
    } catch { console.warn('Could not read plan metadata', item.name) }
  }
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
