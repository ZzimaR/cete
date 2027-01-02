import { panelKey, watchPosition } from './panelHistory.ts'

export const readingStorageKey = 'cete.readingPositions.v1'
const limit = 200
type Place = { top: number; block?: number; offset?: number }

function load() {
  const places = new Map<string, Place>()
  try {
    const rows = JSON.parse(localStorage.getItem(readingStorageKey) ?? '[]')
    if (Array.isArray(rows)) for (const row of rows.slice(-limit)) {
      if (!Array.isArray(row)) continue
      const [key, place] = row
      if (typeof key !== 'string' || !/^[a-f0-9]{1,16}$/.test(key) || !Number.isFinite(place?.top) || place.top <= 0) continue
      const { top, block, offset } = place
      places.set(key, Number.isSafeInteger(block) && block >= 0 && Number.isFinite(offset) ? { top, block, offset } : { top })
    }
  } catch { /* Unavailable or invalid storage starts empty. */ }
  return places
}

let history: Map<string, Place> | undefined

// A Markdown block stays identifiable when a different window width changes line wrapping.
function position(node: HTMLElement): Place {
  const top = node.scrollTop
  const blocks = node.querySelector(':scope > .cete_md')?.children
  if (top > 0 && blocks?.length) {
    const edge = node.getBoundingClientRect().top
    let low = 0, high = blocks.length
    while (low < high) {
      const mid = (low + high) >>> 1
      if (blocks[mid]!.getBoundingClientRect().bottom <= edge) low = mid + 1
      else high = mid
    }
    const block = blocks[low]
    if (block) return { top, block: low, offset: edge - block.getBoundingClientRect().top }
  }
  return { top }
}

/** Attach only after the visible preview has loaded. Hidden tabs have no layout. */
export function readingRef(parts: (string | undefined)[]): React.RefCallback<HTMLElement> {
  const key = panelKey(...parts)
  return node => {
    if (!node) return
    const places = history ??= load()
    const saved = places.get(key)
    if (saved) {
      const block = saved.block === undefined ? undefined : node.querySelector(':scope > .cete_md')?.children[saved.block]
      node.scrollTop = block ? node.scrollTop + block.getBoundingClientRect().top - node.getBoundingClientRect().top + saved.offset! : saved.top
    }
    return watchPosition(node, () => {
      const place = position(node)
      if (!places.delete(key) && !place.top) return
      if (place.top > 0) places.set(key, place)
      if (places.size > limit) places.delete(places.keys().next().value!)
      try {
        if (places.size) localStorage.setItem(readingStorageKey, JSON.stringify([...places]))
        else localStorage.removeItem(readingStorageKey)
      } catch { /* Keep the in-memory positions. */ }
    })
  }
}

export function clearReadingPositions() {
  localStorage.removeItem(readingStorageKey)
  history?.clear()
}
