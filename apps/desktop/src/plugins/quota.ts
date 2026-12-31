import { quotaPlan } from '@cete/contracts/plans.ts'
import type { QuotaSource, QuotaWindow } from '@cete/contracts/desktop.ts'

/** Unified interface implemented by any plugin that can report subscription quota windows. */
export interface QuotaProvider {
  readonly source: QuotaSource
  read(): Promise<QuotaWindow[] | undefined>
}

/** Coalesce concurrent views, including failures, without saving account data to disk. */
export function quotaReader(read: (source: QuotaSource) => Promise<QuotaWindow[] | undefined>) {
  const cache = new Map<QuotaSource, { until: number; value: Promise<QuotaWindow[] | undefined> }>()
  return (source: unknown) => {
    if (typeof source !== 'string' || !quotaPlan(source)) return
    const previous = cache.get(source)
    if (previous && previous.until > Date.now()) return previous.value
    const value = read(source).catch(() => undefined)
    cache.set(source, { until: Date.now() + 60_000, value })
    return value
  }
}

/** Build a cached quota dispatcher from registered `QuotaProvider` plugins. */
export function createQuotaHub(providers: readonly QuotaProvider[]) {
  const bySource = new Map<QuotaSource, QuotaProvider>(providers.map(provider => [provider.source, provider]))
  return quotaReader(async source => {
    const provider = bySource.get(source)
    return provider ? provider.read() : undefined
  })
}
