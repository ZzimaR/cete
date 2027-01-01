import { useCallback, useEffect, useRef, useState } from 'react'
import type { CollabTaskRecord, InboxItemRecord } from '@cete/contracts/types.ts'
import { ceteApi } from '../../api/index.ts'
import { taskGroup } from './TaskProgress.tsx'

export type TaskFilter = 'all' | 'active' | 'completed' | 'review'

export function isActiveTask(task: CollabTaskRecord) {
  return taskGroup(task) === 'active' || task.status === 'paused'
}

/** Both entry points prioritize a reply that can unblock the team. */
export function focusTask(tasks: readonly CollabTaskRecord[]) {
  return tasks.find(task => task.question) ?? tasks.find(task => task.status === 'running') ?? tasks.find(isActiveTask) ?? tasks[0]
}

export async function recentTasks(conversationId?: string, sessionId?: string) {
  const page = await ceteApi.listTasks({ conversationId, sessionId, status: 'all', limit: 100 })
  if (page.activeCount <= page.tasks.filter(isActiveTask).length) return page
  const active = await ceteApi.listTasks({ conversationId, sessionId, status: 'active', limit: 200 })
  const rows = new Map(page.tasks.map(task => [task.id, task]))
  for (const task of active.tasks) rows.set(task.id, task)
  return { tasks: [...rows.values()], activeCount: active.activeCount }
}

export function useTaskCenter(statusFilter: TaskFilter) {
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
        recentTasks(),
      ])
      const rows = new Map(taskRes.tasks.map(task => [task.id, task]))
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
      setSyncError('')
    } catch (err) {
      if (request === generation.current) setSyncError(err instanceof Error ? err.message : String(err))
    } finally {
      if (request === generation.current) setLoading(false)
    }
  }, [statusFilter])

  useEffect(() => {
    const resume = () => { if (!document.hidden) void loadAll(true) }
    void loadAll()
    document.addEventListener('visibilitychange', resume)
    window.addEventListener('focus', resume)
    return () => {
      generation.current++
      document.removeEventListener('visibilitychange', resume)
      window.removeEventListener('focus', resume)
    }
  }, [loadAll])

  const progressing = tasks.some(task => task.question || taskGroup(task) === 'active')
  // Schedule the next poll only after the previous snapshot has settled. There is no manual refresh.
  useEffect(() => {
    if (busy) return
    const delay = progressing || syncError ? 3000 : 15_000
    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    const poll = async () => {
      if (!document.hidden) await loadAll(true)
      if (!stopped) timer = setTimeout(poll, delay)
    }
    timer = setTimeout(poll, delay)
    return () => { stopped = true; clearTimeout(timer) }
  }, [progressing, loadAll, busy, syncError])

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
