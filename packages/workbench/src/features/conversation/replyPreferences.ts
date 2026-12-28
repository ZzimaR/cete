import { useSyncExternalStore } from 'react'

const key = 'cete.expandReplyDetails'
const changed = 'cete:reply-display'
let fallback: boolean | undefined

function read() {
  if (fallback !== undefined) return fallback
  try { return localStorage.getItem(key) === 'true' } catch { return false }
}

function subscribe(refresh: () => void) {
  window.addEventListener(changed, refresh)
  window.addEventListener('storage', refresh)
  return () => {
    window.removeEventListener(changed, refresh)
    window.removeEventListener('storage', refresh)
  }
}

export function useExpandedReplies() {
  return useSyncExternalStore(subscribe, read, () => false)
}

export function setExpandedReplies(expanded: boolean) {
  try {
    localStorage.setItem(key, String(expanded))
    fallback = undefined
  } catch {
    // Embedded browsers may deny storage. Keep the choice for this session.
    fallback = expanded
  }
  window.dispatchEvent(new Event(changed))
  return fallback === undefined
}
