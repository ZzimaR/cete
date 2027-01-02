export const panelStorageKey = 'cete.panelHistory.v1'
const limit = 128 * 1024
export interface PanelLayout {
  open: boolean
  wide: boolean
  listed: boolean
  width?: number
  tabs: string[]
  active?: string
}
type Entry = { selected?: string; filter?: string; top?: number; expanded?: string[]; more?: string[]; layout?: PanelLayout }
let entries: Map<string, Entry> | undefined

/** Opaque lookup keys keep workspace and file names out of the saved view state. */
export function panelKey(...parts: (string | undefined)[]) {
  let hash = 0xcbf29ce484222325n
  for (const byte of new TextEncoder().encode(JSON.stringify(parts))) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n)
  }
  return hash.toString(16)
}

function load() {
  if (entries) return entries
  entries = new Map()
  try {
    const raw = localStorage.getItem(panelStorageKey)
    if (!raw || raw.length > limit) return entries
    const rows = JSON.parse(raw)
    if (Array.isArray(rows)) for (const row of rows.slice(-200)) {
      if (!Array.isArray(row)) continue
      const [id, value] = row
      if (typeof id !== 'string' || !value || typeof value !== 'object') continue
      const ids = (list: unknown) => Array.isArray(list) ? list.filter(item => typeof item === 'string').slice(0, 64) : undefined
      const layout = value.layout
      entries.set(id, {
        layout: layout && Array.isArray(layout.tabs) ? {
          tabs: ids(layout.tabs)!, active: typeof layout.active === 'string' ? layout.active : undefined,
          open: layout.open === true, wide: layout.wide === true, listed: layout.listed === true,
          width: Number.isInteger(layout.width) ? layout.width : undefined,
        } : undefined,
        selected: typeof value.selected === 'string' ? value.selected : undefined,
        filter: typeof value.filter === 'string' ? value.filter : undefined,
        top: Number.isFinite(value.top) && value.top > 0 ? value.top : undefined,
        expanded: ids(value.expanded), more: ids(value.more),
      })
    }
  } catch { /* Storage unavailable or damaged. */ }
  return entries
}

export function panelEntry(id: string): Entry { return load().get(id) ?? {} }

export function clearPanelEntries() {
  localStorage.removeItem(panelStorageKey)
  entries?.clear()
}

export function rememberPanel(id: string, value?: Entry) {
  const items = load()
  if (!value && !items.has(id)) return
  items.delete(id)
  if (value) items.set(id, value)
  let raw = JSON.stringify([...items])
  while (items.size > 200 || new TextEncoder().encode(raw).length > limit) {
    items.delete(items.keys().next().value!)
    raw = JSON.stringify([...items])
  }
  try {
    if (items.size) localStorage.setItem(panelStorageKey, raw)
    else localStorage.removeItem(panelStorageKey)
  } catch { /* Keep in memory. */ }
}

/** Flush on detach and navigation, including when the app closes during a scroll. */
export function watchPosition(view: HTMLElement, write: () => void) {
  let timer: number | undefined
  const save = () => {
    window.clearTimeout(timer)
    if (view.clientHeight) write()
  }
  const schedule = () => {
    window.clearTimeout(timer)
    timer = window.setTimeout(save, 250)
  }
  view.addEventListener('scroll', schedule)
  window.addEventListener('pagehide', save)
  return () => {
    view.removeEventListener('scroll', schedule)
    window.removeEventListener('pagehide', save)
    save()
  }
}
