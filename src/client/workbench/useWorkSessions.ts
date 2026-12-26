import { useCallback, useEffect, useRef, useState } from 'react'
import { legacySessionId, type SessionContextMode, type SessionListItem } from '../../shared/sessions/catalog.ts'
import { ceteApi } from '../api.ts'
import { t } from '../i18n.ts'
import type { Submission } from '../useOutbox.ts'
import type { WorkbenchPreferences } from '../workbenchPreferences.ts'

export type WorkSession = SessionListItem & { draft?: boolean; confirmedId?: string }
export type WorkSessions = ReturnType<typeof useWorkSessions>

export function sessionTitle(row: WorkSession) {
  return row.title || (row.legacy ? t("原有会话") : t("新会话"))
}

function draftTitle(text: string) {
  return text.trim().split(/[\r\n]/, 1)[0]?.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 80) ?? ''
}

function requestId() {
  return Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-')
}

const lastKey = 'cete.work.last.v1'
function lastSelection() {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(lastKey) ?? '[]')
    if (Array.isArray(saved)) return new Map<string, string>(saved.filter(pair =>
      Array.isArray(pair) && typeof pair[0] === 'string' && typeof pair[1] === 'string' && !pair[1].startsWith('draft:')))
  } catch { /* Use the original conversation when storage is unavailable. */ }
  return new Map<string, string>()
}

export function useWorkSessions(targetId: string, prefs: WorkbenchPreferences) {
  const [catalog, setCatalog] = useState(new Map<string, WorkSession[]>())
  const [selections, setSelections] = useState(lastSelection)
  const [drafts, setDrafts] = useState<WorkSession[]>([])
  const [failed, setFailed] = useState('')
  const [browser, setBrowser] = useState(false)
  const [pending, setPending] = useState(new Set<string>())
  const creating = useRef(new Set<string>())
  const revisions = useRef(new Map<string, number>())
  const [pins, setPins] = useState<Set<string>>(() => {
    try { return new Set(JSON.parse(localStorage.getItem('cete.sessions.pins') ?? '[]')) } catch { return new Set() }
  })
  const pin = (id: string) => {
    const next = new Set(pins)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setPins(next)
    try { localStorage.setItem('cete.sessions.pins', JSON.stringify([...next])) } catch { /* In-memory only. */ }
  }
  const refresh = useCallback(async (id: string) => {
    if (!id) return
    const revision = (revisions.current.get(id) ?? 0) + 1
    revisions.current.set(id, revision)
    try {
      const rows = await ceteApi.listSessions(id)
      if (revision !== revisions.current.get(id)) return
      if (!rows?.length || rows.some(row => row.targetId !== id)) throw new Error(t("会话列表无法加载"))
      setCatalog(prev => new Map(prev).set(id, rows))
      setFailed(prev => prev === id ? '' : prev)
    } catch {
      if (revision === revisions.current.get(id)) setFailed(id)
    }
  }, [])
  useEffect(() => {
    const reload = () => void refresh(targetId)
    reload()
    window.addEventListener('focus', reload)
    return () => window.removeEventListener('focus', reload)
  }, [targetId, refresh, browser])

  // Never persist a provisional ID separately from its recoverable text.
  useEffect(() => {
    const stable = [...selections].filter(([, id]) => !id.startsWith('draft:'))
    try { localStorage.setItem(lastKey, JSON.stringify(stable)) } catch { /* In-memory only. */ }
  }, [selections])

  const restoreDrafts = useCallback((rows: WorkSession[], selected: Map<string, string>) => {
    setDrafts(prev => [...prev, ...rows])
    if (selected.size) setSelections(prev => new Map([...prev, ...selected]))
  }, [])
  const choose = useCallback((id: string, sessionId: string) => {
    setSelections(prev => new Map(prev).set(id, sessionId))
    setBrowser(false)
  }, [])
  const start = useCallback((id: string, mode: SessionContextMode = prefs.defaultContextMode) => {
    const draftId = 'draft:' + requestId()
    const now = Date.now()
    setDrafts(prev => [{
      targetId: id, id: draftId, title: '', contextMode: mode, legacy: false, draft: true,
      messageCount: 0, createdAtMs: now, updatedAtMs: now,
    }, ...prev])
    choose(id, draftId)
    return draftId
  }, [choose, prefs.defaultContextMode])
  const started = useRef(false)
  useEffect(() => {
    if (!targetId || started.current) return
    started.current = true
    if (prefs.startNewSession) start(targetId)
  }, [targetId, prefs.startNewSession, start])

  const key = selections.get(targetId) ?? legacySessionId(targetId)
  const discardEmpty = useCallback((id: string, target: string) => {
    if (creating.current.has(id)) return
    setDrafts(prev => prev.filter(row => row.id !== id))
    setSelections(prev => {
      if (prev.get(target) !== id) return prev
      const next = new Map(prev)
      next.delete(target)
      return next
    })
  }, [])
  const active = [...drafts, ...(catalog.get(targetId) ?? [])].find(row => row.targetId === targetId && row.id === key)
  const sessionId = key === legacySessionId(targetId) || active?.draft ? undefined : key
  const unavailable = Boolean(sessionId && !active)
  const setMode = (mode: SessionContextMode) => {
    if (!active?.confirmedId && !creating.current.has(key)) setDrafts(prev => prev.map(row => row.id === key ? { ...row, contextMode: mode } : row))
  }

  const save = async (row: WorkSession, action: 'rename' | 'archive' | 'restore', title = '') => {
    if (row.draft) {
      if (action === 'rename') setDrafts(prev => prev.map(item => item.id === row.id ? { ...item, title } : item))
      else setDrafts(prev => prev.filter(item => item.id !== row.id))
    } else {
      await ceteApi.changeSession({ botId: row.targetId, sessionId: row.id, action, title })
      await refresh(row.targetId)
    }
    if (action === 'archive' && selections.get(row.targetId) === row.id) {
      setSelections(prev => prev.get(row.targetId) === row.id ? new Map(prev).set(row.targetId, legacySessionId(row.targetId)) : prev)
      setBrowser(false)
    }
  }

  // Reuse both request IDs on an ambiguous network retry. Never resolve an in-flight
  // request from the currently displayed session, which may have changed meanwhile.
  const sendDraft = active?.draft ? async (submission: Submission) => {
    if (creating.current.has(key)) throw new Error(t("正在确认上一条消息，请稍后发送。"))
    creating.current.add(key)
    setPending(new Set(creating.current))
    try {
      const title = active.title || (prefs.previewDraftTitle && draftTitle(submission.text)) || t("新会话")
      const session = await ceteApi.changeSession({
        action: 'create', botId: targetId, title, clientRequestId: key, contextMode: active.contextMode ?? 'standard',
      })
      if (!session.id || session.targetId !== targetId || session.legacy) throw new Error(t("创建会话失败"))
      // The server has fixed the mode even if submission fails and the draft must be retried.
      if (active.confirmedId && active.confirmedId !== session.id) throw new Error(t("创建会话失败"))
      setDrafts(prev => prev.map(row => row.id === key ? { ...row, confirmedId: session.id } : row))
      await ceteApi.outbox(targetId, { ...submission, action: 'submit', id: key.slice(6) }, session.id)
      setCatalog(prev => new Map(prev).set(targetId, [
        { ...session, messageCount: 1 }, ...(prev.get(targetId) ?? []).filter(item => item.id !== session.id),
      ]))
      setSelections(prev => prev.get(targetId) === key ? new Map(prev).set(targetId, session.id) : prev)
      setDrafts(prev => prev.filter(item => item.id !== key))
      void refresh(targetId)
    } finally {
      creating.current.delete(key)
      setPending(new Set(creating.current))
    }
  } : undefined

  const [composing, setComposing] = useState<{ id: string; title: string }>()
  const titleFor = (row: WorkSession, text: string) => {
    if (!row.draft || row.title || !prefs.previewDraftTitle) return sessionTitle(row)
    return (composing?.id === row.id ? composing.title : draftTitle(text)) || t("新会话")
  }
  const pendingIds = new Set(drafts.map(row => row.confirmedId).filter(Boolean))
  const all = [...drafts, ...[...catalog.values()].flat().filter(row => !pendingIds.has(row.id))]
  const sorted = all.sort((a, b) => Number(pins.has(b.id)) - Number(pins.has(a.id)) ||
    (b.lastAtMs ?? b.updatedAtMs) - (a.lastAtMs ?? a.updatedAtMs))
  const current = sorted.filter(row => row.targetId === targetId && row.archivedAtMs === undefined)
  const recent = current.slice(0, prefs.recentLimit)
  if (active && !recent.includes(active) && active.archivedAtMs === undefined) recent.splice(-1, 1, active)
  return {
    drafts, selections, catalog, restoreDrafts,
    key, active, discardEmpty, recent, sorted, refresh, start, choose, setMode, save, pin, pins, browser, setBrowser, titleFor,
    error: failed === targetId && Boolean(targetId), unavailable, pending: pending.has(key),
    onComposingChange: (isComposing: boolean, text: string) => setComposing(isComposing ? { id: key, title: draftTitle(text) } : undefined),
    scope: { key, sessionId, sendDraft },
  }
}
