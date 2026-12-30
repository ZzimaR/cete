import { execFile } from 'node:child_process'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { promisify } from 'node:util'
import type { AntigravityAction, AntigravityModel, AntigravityResult, AntigravityState, QuotaWindow } from '@cete/contracts/desktop.ts'
import { validModel } from '@cete/contracts/providers.ts'
import { contextWindow, effortNames, type Effort } from '@cete/contracts/reasoning.ts'
import { groupAcpModels, resolveGroupedModelId, type AcpHarnessSpec } from '../../runtime/acp.ts'
import { acquireSignedCli, withSignedCli } from '../local-cli.ts'
import { quotaLabel, type QuotaProvider } from '../quota.ts'

const run = promisify(execFile)
const effortOrder = Object.keys(effortNames) as Effort[]
const authFailurePattern = /not\s+(?:signed|logged)\s+in|unauthenticated|login\s+required|sign\s+in|unauthorized|no\s+active\s+account|credentials/i

const listLifetime = 6 * 60 * 60 * 1000

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** Parse `agy usage --json` output into normalized quota windows. */
export function antigravityWindows(response: unknown): QuotaWindow[] | undefined {
  if (!record(response) || !record(response.command) || response.command.name !== 'usage' || !record(response.command.data)) return
  const groups = response.command.data.groups
  if (!Array.isArray(groups)) return
  const windows: QuotaWindow[] = []
  for (const group of groups) {
    if (!record(group) || !Array.isArray(group.buckets)) continue
    const label = quotaLabel(group.name)
    if (!label) continue
    for (const bucket of group.buckets) {
      if (!record(bucket)) continue
      const { remaining_fraction: fraction, reset_time: reset } = bucket
      const name = quotaLabel(bucket.name)
      if (!name || typeof fraction !== 'number' || !(fraction >= 0 && fraction <= 1)) continue
      const resetAt = typeof reset === 'string' ? Date.parse(reset) : NaN
      windows.push({ group: label, name, remaining: fraction * 100,
        ...(Number.isFinite(resetAt) && { resetAt }) })
    }
  }
  return windows.length ? windows : undefined
}

/** QuotaProvider implementation for the Antigravity built-in plugin. */
export const antigravityQuotaProvider: QuotaProvider = {
  source: 'antigravity',
  async read() {
    if (process.platform !== 'win32') return
    const result = await withSignedCli('antigravity', async ({ file, env, cwd }) => {
      const { stdout } = await run(file, ['usage', '--json'], { env, cwd, timeout: 12_000, maxBuffer: 256 * 1024, windowsHide: true })
      return antigravityWindows(JSON.parse(stdout.trim()))
    })
    return result.status === 'ok' ? result.value : undefined
  },
}

/** ACP harness descriptor for the Antigravity built-in plugin. */
export const antigravityHarness: AcpHarnessSpec = {
  id: 'antigravity',
  async resolve() {
    const cli = await acquireSignedCli('antigravity', 0)
    if (cli.status !== 'ok') return
    return { command: cli.file, args: ['acp'], env: cli.env, cwd: cli.cwd, release: cli.release }
  },
}

/**
 * Parse `agy models` tab-separated output and group effort variants (e.g. `gemini-4-neon-high`)
 * into clean models with native effort levels. Standalone models keep their original slug.
 */
export function parseAntigravityModels(stdout: string): AntigravityModel[] {
  const entries: { id: string; name: string }[] = []
  for (const rawLine of stdout.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    const [idPart, ...rest] = line.split('\t')
    const id = idPart?.trim() ?? ''
    if (!id) continue
    const name = rest.join('\t').trim() || id
    entries.push({ id, name })
  }
  return groupAcpModels(entries, 'antigravity')
}

/** Map a grouped Cete model slug + effort back to the exact ACP modelId. */
export function resolveAntigravityModelId(state: AntigravityState | undefined, model: string, effort?: string): string {
  return resolveGroupedModelId(state?.models, model, effort)
}

type Stored = { connected: boolean; models: AntigravityModel[]; listedAt?: number }

export type AntigravityProbe = () => Promise<{ status: 'ok'; models: AntigravityModel[] } | { status: 'missing' | 'unauthenticated' | 'unsupported' | 'failed' }>

export async function defaultAntigravityProbe(): ReturnType<AntigravityProbe> {
  const result = await withSignedCli('antigravity', async ({ file, env, cwd }) => {
    try {
      const { stdout, stderr } = await run(file, ['models'], { env, cwd, timeout: 15_000, maxBuffer: 512 * 1024, windowsHide: true })
      const models = parseAntigravityModels(stdout)
      if (!models.length) {
        return authFailurePattern.test(stderr) ? { status: 'unauthenticated' as const } : { status: 'unauthenticated' as const }
      }
      return { status: 'ok' as const, models }
    } catch (error) {
      const stderr = String((error as { stderr?: unknown })?.stderr ?? '')
      const stdout = String((error as { stdout?: unknown })?.stdout ?? '')
      if (authFailurePattern.test(stderr + '\n' + stdout)) return { status: 'unauthenticated' as const }
      return { status: 'failed' as const }
    }
  })
  if (result.status !== 'ok') {
    if (result.status === 'unsupported') return { status: 'unsupported' }
    if (result.status === 'unverified') return { status: 'failed' }
    return { status: 'missing' }
  }
  return result.value
}

function sanitizeStored(raw: unknown): Stored {
  if (!raw || typeof raw !== 'object') return { connected: false, models: [] }
  const data = raw as Partial<Stored>
  const models: AntigravityModel[] = []
  if (Array.isArray(data.models)) {
    for (const item of data.models) {
      if (!item || typeof item !== 'object' || typeof item.slug !== 'string' || !validModel('antigravity', item.slug)) continue
      const efforts = Array.isArray(item.efforts)
        ? item.efforts.filter((e): e is Effort => typeof e === 'string' && effortOrder.includes(e as Effort))
        : undefined
      const variants = item.variants && typeof item.variants === 'object'
        ? Object.fromEntries(Object.entries(item.variants).filter(([k, v]) => effortOrder.includes(k as Effort) && typeof v === 'string' && validModel('antigravity', v))) as Partial<Record<Effort, string>>
        : undefined
      const defaultEffort = typeof item.defaultEffort === 'string' && effortOrder.includes(item.defaultEffort as Effort)
        ? item.defaultEffort as Effort : undefined
      const window = Number.isSafeInteger(item.contextWindow) && Number(item.contextWindow) > 0
        ? Number(item.contextWindow) : contextWindow('antigravity', item.slug)
      models.push({
        slug: item.slug,
        name: typeof item.name === 'string' && item.name.trim() ? item.name.trim() : item.slug,
        ...(efforts?.length ? { efforts } : {}),
        ...(variants && Object.keys(variants).length ? { variants } : {}),
        ...(defaultEffort ? { defaultEffort } : {}),
        ...(window ? { contextWindow: window } : {}),
      })
    }
  }
  return {
    connected: Boolean(data.connected && models.length),
    models: data.connected ? models : [],
    ...(typeof data.listedAt === 'number' ? { listedAt: data.listedAt } : {}),
  }
}

/** Manages the local Antigravity CLI connection, model catalog, and runtime-observed context windows. */
export class AntigravityAccounts {
  private data: Stored = { connected: false, models: [] }
  private file: string
  private probe: AntigravityProbe

  constructor(file: string, probe: AntigravityProbe = defaultAntigravityProbe) {
    this.file = file
    this.probe = probe
    if (existsSync(file)) {
      try {
        this.data = sanitizeStored(JSON.parse(readFileSync(file, 'utf8')))
      } catch {}
    }
  }

  private save() {
    try {
      writeFileSync(this.file + '.tmp', JSON.stringify(this.data, null, 2), { mode: 0o600 })
      renameSync(this.file + '.tmp', this.file)
    } catch {}
  }

  status(): AntigravityState {
    return {
      connected: this.data.connected,
      models: this.data.connected ? this.data.models.map(item => ({
        ...item,
        ...(item.efforts ? { efforts: [...item.efforts] } : {}),
        ...(item.variants ? { variants: { ...item.variants } } : {}),
      })) : [],
    }
  }

  /** Merge runtime-observed context window sizes without discarding existing discoveries. */
  private mergeWindows(fresh: AntigravityModel[]) {
    const previous = new Map(this.data.models.map(item => [item.slug, item.contextWindow]))
    return fresh.map(model => ({
      ...model,
      contextWindow: previous.get(model.slug) ?? model.contextWindow,
    }))
  }

  async manage(action: AntigravityAction): Promise<AntigravityResult> {
    if (action.kind === 'disconnect') {
      this.data = { connected: false, models: [] }
      this.save()
      return { status: 'ok', state: this.status() }
    }
    const result = await this.probe()
    if (result.status !== 'ok') {
      return { status: result.status, state: this.status() }
    }
    this.data = {
      connected: true,
      models: this.mergeWindows(result.models),
      listedAt: Date.now(),
    }
    this.save()
    return { status: 'ok', state: this.status() }
  }

  /** Quietly refresh models on startup if the list is stale. */
  async refreshModels(): Promise<boolean> {
    if (!this.data.connected || (this.data.listedAt ?? 0) > Date.now() - listLifetime) return false
    const result = await this.probe().catch(() => ({ status: 'failed' as const }))
    if (result.status !== 'ok') return false
    const merged = this.mergeWindows(result.models)
    const changed = JSON.stringify(merged) !== JSON.stringify(this.data.models)
    this.data = { connected: true, models: merged, listedAt: Date.now() }
    this.save()
    return changed
  }

  /** Update a model's discovered context window when ACP `usage_update.size` reports it live. */
  recordContextWindow(modelSlug: string, size: number): boolean {
    if (!this.data.connected || !Number.isSafeInteger(size) || size < 16_000 || size > 10_000_000) return false
    const target = this.data.models.find(item => item.slug === modelSlug || Object.values(item.variants ?? {}).includes(modelSlug))
    if (!target || target.contextWindow === size) return false
    target.contextWindow = size
    this.save()
    return true
  }
}
