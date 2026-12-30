import type { QuotaSource, QuotaWindow } from '@cete/contracts/desktop.ts'
import { containsSecretPattern } from '@cete/contracts/secret-patterns.ts'

/** Unified interface implemented by any plugin that can report subscription quota windows. */
export interface QuotaProvider {
  readonly source: QuotaSource
  read(): Promise<QuotaWindow[] | undefined>
}

/** Only short display names should reach the renderer, never free-form account metadata. */
export function quotaLabel(value: unknown) {
  if (typeof value === 'string' && /^[\p{L}\p{N} ._()+&-]{1,80}$/u.test(value) && !containsSecretPattern(value)) return value.trim()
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

/** Build a cached quota dispatcher from registered `QuotaProvider` plugins. */
export function createQuotaHub(providers: readonly QuotaProvider[]) {
  const bySource = new Map<QuotaSource, QuotaProvider>(providers.map(provider => [provider.source, provider]))
  return quotaReader(async source => {
    const provider = bySource.get(source)
    return provider ? provider.read() : undefined
  })
}
