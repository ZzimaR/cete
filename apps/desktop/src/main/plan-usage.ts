import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { QuotaSource, QuotaWindow } from '@cete/contracts/desktop.ts'
import { codexUsage } from './codex-usage.ts'
import { withSignedCli } from './local-cli.ts'
import { quotaLabel } from './quota-label.ts'

const run = promisify(execFile)

async function readQuota(source: QuotaSource) {
  if (process.platform !== 'win32') return
  const result = await withSignedCli(source, async ({ file, env, cwd }) => {
    if (source === 'codex') return await codexUsage(file)
    const { stdout } = await run(file, ['usage', '--json'], { env, cwd, timeout: 12000, maxBuffer: 256 * 1024, windowsHide: true })
    return antigravityWindows(JSON.parse(stdout.trim()))
  })
  return result.status === 'ok' ? result.value : undefined
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function antigravityWindows(response: unknown) {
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

/** Coalesce concurrent views, including failures, without saving account data to disk. */
export function quotaReader(read: (source: QuotaSource) => Promise<QuotaWindow[] | undefined>) {
  const cache = new Map<QuotaSource, { until: number; value: Promise<QuotaWindow[] | undefined> }>()
  return (source: unknown) => {
    if (source !== 'antigravity' && source !== 'codex') return
    const previous = cache.get(source)
    if (previous && previous.until > Date.now()) return previous.value
    const value = read(source).catch(() => undefined)
    cache.set(source, { until: Date.now() + 60_000, value })
    return value
  }
}

export const planUsage = quotaReader(readQuota)
