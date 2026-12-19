import { useCallback, useEffect, useRef, useState } from 'react'
import type { CollabTaskRecord, InboxItemRecord } from '../shared/types.ts'
import { ceteApi } from './api.ts'
import { taskGroup } from './TaskProgress.tsx'

export type TaskFilter = 'all' | 'active' | 'completed' | 'review'

export function useTaskCenter(
  statusFilter: TaskFilter,
  onUnreadChange?: (unread: number, activeTasks: number) => void,
) {
  const [inbox, setInbox] = useState<InboxItemRecord[]>([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [tasks, setTasks] = useState<CollabTaskRecord[]>([])
  const [activeCount, setActiveCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [syncError, setSyncError] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const generation = useRef(0)

  const loadAll = useCallback(async (silent = false) => {
    const request = ++generation.current
    if (!silent) setLoading(true)
    try {
      const [inbRes, taskRes] = await Promise.all([
        ceteApi.listInbox({ limit: 80 }),
        ceteApi.listTasks({ status: 'all', limit: 100 }),
      ])
      // Older tasks can remain active after they leave the recent history page.
      const rows = new Map(taskRes.tasks.map(task => [task.id, task]))
      if (taskRes.activeCount > taskRes.tasks.filter(task => taskGroup(task) === 'active' || task.status === 'paused').length) {
        const running = await ceteApi.listTasks({ status: 'active', limit: 200 })
        for (const task of running.tasks) rows.set(task.id, task)
      }
      if (statusFilter === 'review') {
        const reviewed = await ceteApi.listTasks({ reviewsOnly: true, limit: 100 })
        for (const task of reviewed.tasks) rows.set(task.id, task)
      }
      if (statusFilter === 'completed') {
        const completed = await ceteApi.listTasks({ status: 'completed', limit: 100 })
        for (const task of completed.tasks) rows.set(task.id, task)
      }
      if (request !== generation.current) return
      setInbox(inbRes.items)
      setUnreadCount(inbRes.unreadCount)
      setTasks([...rows.values()])
      setActiveCount(taskRes.activeCount)
      onUnreadChange?.(inbRes.unreadCount, taskRes.activeCount)
      setSyncError('')
    } catch (err) {
      if (request === generation.current) setSyncError(err instanceof Error ? err.message : String(err))
    } finally {
      if (request === generation.current) setLoading(false)
    }
  }, [onUnreadChange, statusFilter])

  useEffect(() => {
    void loadAll()
    return () => { generation.current++ }
  }, [loadAll])

  // Schedule the next poll only after the previous snapshot has settled.
  useEffect(() => {
    if ((activeCount <= 0 && !syncError) || busy) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    const poll = async () => {
      if (!document.hidden) await loadAll(true)
      if (!stopped) timer = setTimeout(poll, 3000)
    }
    timer = setTimeout(poll, 3000)
    return () => { stopped = true; clearTimeout(timer) }
  }, [activeCount, loadAll, busy, syncError])

  const change = async (action: () => Promise<unknown>) => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await action()
      await loadAll(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return { inbox, unreadCount, tasks, activeCount, loading, syncError, error, setError, busy, loadAll, change }
}
