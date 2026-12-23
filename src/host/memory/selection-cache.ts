// Only validated labels or indices belong here. A fresh scoped shortlist is
// always required to interpret them, including on a cache hit.
export class SelectionCache<T extends string | number> {
  private readonly entries = new Map<string, { values: T[]; until: number }>()

  read(key: string) {
    const entry = this.entries.get(key)
    if (entry && entry.until > Date.now()) return entry.values
    this.entries.delete(key)
  }

  put(key: string, values: T[]) {
    if (this.entries.size >= 256) this.entries.delete(this.entries.keys().next().value!)
    this.entries.set(key, { values, until: Date.now() + 10 * 60_000 })
  }
}
