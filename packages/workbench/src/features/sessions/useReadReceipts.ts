import { useEffect, useReducer, useRef, type RefObject } from 'react'

const key = (id: string) => 'cete:seen:' + id

const manualKey = (id: string) => 'cete:unread:' + id
const manualEvent = 'cete:reading-changed'
export function manuallyUnread(id: string) {
  try { return localStorage.getItem(manualKey(id)) === '1' } catch { return false }
}

export function toggleUnread(id: string) {
  try {
    if (manuallyUnread(id)) localStorage.removeItem(manualKey(id))
    else localStorage.setItem(manualKey(id), '1')
    window.dispatchEvent(new Event(manualEvent))
  } catch { /* Storage is unavailable. */ }
}

function stored(id: string) {
  try {
    const value = Number(localStorage.getItem(key(id)))
    return Number.isFinite(value) ? value : 0
  } catch { return 0 }
}

// Reading a room requires its latest message to be displayed, not just selected.
export function useReadReceipts(
  id: string, latest: number, reading: boolean, scroll: RefObject<HTMLElement | null>,
) {
  const seen = useRef(new Map<string, number>())
  const [, update] = useReducer(n => n + 1, 0)
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key?.startsWith('cete:unread:')) return update()
      if (!event.key?.startsWith('cete:seen:')) return
      const target = event.key.slice('cete:seen:'.length)
      seen.current.set(target, Math.max(stored(target), seen.current.get(target) ?? 0))
      update()
    }
    window.addEventListener('storage', sync)
    const change = () => update()
    window.addEventListener(manualEvent, change)
    return () => {
      window.removeEventListener('storage', sync)
      window.removeEventListener(manualEvent, change)
    }
  }, [])

  useEffect(() => {
    const node = scroll.current
    if (!reading || !id || !latest || !node) return
    let visible = false
    const mark = () => {
      if (!visible || document.hidden || !document.hasFocus() || scroll.current !== node || !node.clientHeight ||
        node.scrollHeight - node.scrollTop - node.clientHeight > 4) return
      if (manuallyUnread(id)) toggleUnread(id)
      if (latest <= Math.max(stored(id), seen.current.get(id) ?? 0)) return
      seen.current.set(id, latest)
      try { localStorage.setItem(key(id), String(latest)) } catch { /* Keep the in-memory receipt. */ }
      update()
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = !!entry?.isIntersecting
      mark()
    })
    observer.observe(node)
    node.addEventListener('scroll', mark)
    window.addEventListener('focus', mark)
    document.addEventListener('visibilitychange', mark)
    return () => {
      visible = false
      observer.disconnect()
      node.removeEventListener('scroll', mark)
      window.removeEventListener('focus', mark)
      document.removeEventListener('visibilitychange', mark)
    }
  }, [id, latest, reading, scroll])

  return (item: { id: string; messageCount?: number; lastMessageAtMs?: number; replyTimes?: number[]; since?: number }) => {
    const at = Math.max(seen.current.get(item.id) ?? 0, stored(item.id), item.since ?? 0)
    const count = item.replyTimes?.filter(time => time > at).length ??
      Number((item.messageCount ?? 0) > 0 && (item.lastMessageAtMs ?? 0) > at)
    return count || Number(manuallyUnread(item.id))
  }
}
