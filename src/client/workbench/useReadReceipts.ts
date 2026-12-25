import { useEffect, useReducer, useRef, type RefObject } from 'react'
import type { PublicBotRecord } from '../../shared/types.ts'

const key = (id: string) => 'cete:seen:' + id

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
      if (!event.key?.startsWith('cete:seen:')) return
      const target = event.key.slice('cete:seen:'.length)
      seen.current.set(target, Math.max(stored(target), seen.current.get(target) ?? 0))
      update()
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])

  useEffect(() => {
    const node = scroll.current
    if (!reading || !id || !latest || !node) return
    let visible = false
    const mark = () => {
      if (!visible || document.hidden || scroll.current !== node || !node.clientHeight ||
        node.scrollHeight - node.scrollTop - node.clientHeight > 4) return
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
    document.addEventListener('visibilitychange', mark)
    return () => {
      visible = false
      observer.disconnect()
      node.removeEventListener('scroll', mark)
      document.removeEventListener('visibilitychange', mark)
    }
  }, [id, latest, reading, scroll])

  return (bot: PublicBotRecord) => {
    const last = bot.lastMessageAtMs ?? 0
    return (bot.messageCount ?? 0) > 0 && last > Math.max(seen.current.get(bot.id) ?? 0, stored(bot.id))
  }
}
