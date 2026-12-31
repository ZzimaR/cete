import { useCallback, useEffect, useRef, useState } from 'react'
import type { CeteStatusSnapshot, PublicBotRecord, SkillRecord } from '@cete/contracts/types.ts'
import { ceteApi } from '../api/index.ts'

export function useWorkbenchCatalog() {
  const [status, setStatus] = useState<CeteStatusSnapshot | null>(null)
  const [bots, setBots] = useState<PublicBotRecord[]>([])
  const [skills, setSkills] = useState<SkillRecord[]>([])
  const [loaded, setLoaded] = useState(false)
  const [selectedId, setSelectedId] = useState('')
  const [globalError, setGlobalError] = useState('')
  const statusRefreshSeq = useRef(0)
  const refreshAllSeq = useRef(0)

  useEffect(() => {
    if (selectedId) try { localStorage.setItem('cete.lastTarget', selectedId) } catch { /* In-memory only. */ }
  }, [selectedId])

  const refreshAll = useCallback(async (keepSelection?: string) => {
    // A background snapshot taken before a deletion must not restore the old roster.
    statusRefreshSeq.current++
    const seq = ++refreshAllSeq.current
    try {
      // The agents must stay reachable when only the overview fails.
      const [snapshot, list, skillList] = await Promise.all([
        ceteApi.getStatus().catch((err: unknown) => {
          if (seq === refreshAllSeq.current) setGlobalError(err instanceof Error ? err.message : String(err))
          return null
        }),
        ceteApi.listBots(),
        ceteApi.listSkills().catch(() => []),
      ])
      if (seq !== refreshAllSeq.current) return
      if (snapshot) setStatus(snapshot)
      setBots(list)
      setSkills(skillList)
      setSelectedId(previous => {
        const wanted = keepSelection ?? previous
        if (wanted && list.some(bot => bot.id === wanted)) return wanted
        if (!previous && keepSelection === undefined) {
          try {
            const saved = localStorage.getItem('cete.lastTarget')
            if (saved && list.some(bot => bot.id === saved)) return saved
          } catch { /* Use the first target on this device. */ }
        }
        return list[0]?.id ?? ''
      })
    } catch (err) {
      if (seq !== refreshAllSeq.current) return
      setGlobalError(err instanceof Error ? err.message : String(err))
    } finally {
      if (seq === refreshAllSeq.current) setLoaded(true)
    }
  }, [])

  const refreshStatusAndSkills = useCallback(async () => {
    const seq = ++statusRefreshSeq.current
    try {
      const [snapshot, skillList, botList] = await Promise.all([
        ceteApi.getStatus(),
        ceteApi.listSkills().catch(() => null),
        ceteApi.listBots().catch(() => null),
      ])
      if (statusRefreshSeq.current !== seq) return
      setStatus(snapshot)
      if (skillList) setSkills(skillList)
      if (botList) setBots(botList)
    } catch {
      // A background refresh should never disrupt active runs.
    }
  }, [])

  const updateInboxCounts = useCallback((unread: number, active: number) => {
    setStatus(previous => previous && (previous.unreadInboxCount !== unread || previous.activeTasksCount !== active)
      ? { ...previous, unreadInboxCount: unread, activeTasksCount: active } : previous)
  }, [])

  const updateBot = useCallback((updated: PublicBotRecord) => {
    setBots(previous => previous.map(bot => bot.id === updated.id ? updated : bot))
  }, [])

  return { status, bots, skills, loaded, selectedId, setSelectedId, globalError, setGlobalError,
    refreshAll, refreshStatusAndSkills, updateInboxCounts, updateBot }
}
