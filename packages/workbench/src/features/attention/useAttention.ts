import { useCallback, useEffect, useRef, useState } from 'react'
import type { ApprovalDecision, AttentionSnapshot } from '@cete/contracts/types.ts'
import { ceteApi } from '../../api/index.ts'

const EMPTY: AttentionSnapshot = { approvals: [], commands: [], failures: [], tasks: [], running: [] }

/** Follow every conversation, including rooms and background tasks without an open stream. */
export function useAttention(runs: number, onChanged: () => void, onAsked: () => void) {
  const [snapshot, setSnapshot] = useState(EMPTY)
  const current = useRef({ text: JSON.stringify(EMPTY), failures: '[]', running: '', version: 0, loaded: false })
  const changed = useRef(onChanged)
  changed.current = onChanged
  const asked = useRef(onAsked)
  asked.current = onAsked
  const seen = useRef(new Set<string>())

  const accept = useCallback((next: AttentionSnapshot) => {
    const text = JSON.stringify(next)
    if (text === current.current.text) return
    const failures = JSON.stringify(next.failures)
    const running = next.running.join()
    // A run this page did not start has ended or failed. Its messages are not on screen yet.
    const notify = current.current.loaded && (failures !== current.current.failures || running !== current.current.running)
    current.current = { ...current.current, text, failures, running, loaded: true }
    setSnapshot(next)
    const waiting = new Set(next.approvals.map(item => item.id))
    const fresh = [...waiting].some(id => !seen.current.has(id))
    seen.current = waiting
    if (fresh) asked.current()
    if (notify) changed.current()
  }, [])

  const refresh = useCallback(async () => {
    const version = ++current.current.version
    try {
      const next = await ceteApi.attention()
      if (version === current.current.version) accept(next)
    } catch { /* Keep the last known requests while reconnecting. */ }
  }, [accept])

  const busy = runs > 0 || snapshot.approvals.length > 0 || snapshot.running.length > 0 || snapshot.commands.length > 0
  useEffect(() => {
    let stopped = false
    let timer: number | undefined
    // Keep polling in a hidden tab. The host treats a silent client as nobody being there to answer.
    const poll = async () => {
      await refresh()
      if (!stopped) timer = window.setTimeout(poll, document.hidden ? 5000 : busy ? 1000 : 4000)
    }
    const wake = () => { if (!document.hidden) void refresh() }
    void poll()
    document.addEventListener('visibilitychange', wake)
    return () => {
      stopped = true
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', wake)
    }
  }, [busy, refresh])

  // Do not leave a finished run marked as working until the next poll.
  useEffect(() => { void refresh() }, [runs, refresh])

  const decide = useCallback(async (id: string, decision: ApprovalDecision) => {
    current.current.version++
    try {
      accept(await ceteApi.decideApproval(id, decision))
    } catch (error) {
      void refresh()
      throw error
    }
  }, [accept, refresh])

  const stopCommand = useCallback(async (id: string) => {
    current.current.version++
    // It may have ended by itself a moment ago. The next poll shows the truth either way.
    try { accept(await ceteApi.stopCommand(id)) } catch { void refresh() }
  }, [accept, refresh])

  return { ...snapshot, decide, stopCommand, refresh }
}
