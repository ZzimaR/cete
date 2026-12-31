import { useCallback, useEffect, useRef, useState } from 'react'
import { legacySessionId, type SessionAccess, type SessionContextMode, type SessionListItem } from '@cete/contracts/sessions/catalog.ts'
import { ceteApi } from '../../api/index.ts'
import { t } from '../../i18n/index.ts'
import type { Submission } from '../conversation/useOutbox.ts'
import type { WorkbenchPreferences } from '../../preferences/workbenchPreferences.ts'
import type { ProjectRecord } from '@cete/contracts/projects.ts'
import { projectAt, projectName } from '../workspace/projects.ts'

export type WorkSession = SessionListItem & { draft?: boolean; hasDraft?: boolean; confirmedId?: string; projectSource?: string; folderId?: string }
export type WorkSessions = ReturnType<typeof useWorkSessions>

export function sessionTitle(row: WorkSession) {
  return row.title || (row.legacy ? t("Original session") : t("New session"))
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
  const [operation, setOperation] = useState<{ kind: 'rename' | 'tags' | 'export' | 'copy' | 'mute' | 'archive'; row: WorkSession; color?: number }>()
  const [catalog, setCatalog] = useState(new Map<string, WorkSession[]>())
  const [selections, setSelections] = useState(lastSelection)
  const [drafts, setDrafts] = useState<WorkSession[]>([])
  const [folders, setFolders] = useState(new Map<string, ProjectRecord[]>())
  const folderRequests = useRef(new Map<string, number>())
  const loadFolders = useCallback(async (id: string, action?: Parameters<typeof ceteApi.listProjects>[0]) => {
    const revision = (folderRequests.current.get(id) ?? 0) + 1
    folderRequests.current.set(id, revision)
    const rows = await ceteApi.listProjects(action, id)
    if (folderRequests.current.get(id) === revision) setFolders(prev => new Map(prev).set(id, rows))
    return rows
  }, [])
  const [failed, setFailed] = useState('')
  const [browser, setBrowserState] = useState(false)
  const [browserScope, setBrowserScope] = useState('')
  const [allLoaded, setAllLoaded] = useState(false)
  const picking = useRef(false)
  const [switching, setSwitching] = useState(false)
  const [pending, setPending] = useState(new Set<string>())
  const creating = useRef(new Set<string>())
  const revisions = useRef(new Map<string, number>())
  const setBrowser = useCallback((open: boolean) => {
    if (open) setBrowserScope('')
    setBrowserState(open)
  }, [])
  const openBrowser = useCallback((scope = '') => {
    setBrowserScope(scope)
    setBrowserState(true)
  }, [])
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
      if (!rows?.length || rows.some(row => row.targetId !== id)) throw new Error(t("Unable to load sessions"))
      setCatalog(prev => new Map(prev).set(id, rows))
      setFailed(prev => prev === id ? '' : prev)
    } catch {
      if (revision === revisions.current.get(id)) setFailed(id)
    }
  }, [])
  const refreshAll = useCallback(async () => {
    const startedAt = new Map(revisions.current)
    try {
      const rows = await ceteApi.listAllSessions()
      if (!Array.isArray(rows)) return
      const grouped = new Map<string, WorkSession[]>()
      for (const row of rows) {
        const list = grouped.get(row.targetId)
        if (list) list.push(row)
        else grouped.set(row.targetId, [row])
      }
      setCatalog(prev => {
        const next = new Map(prev)
        for (const [id, list] of grouped) {
          if ((revisions.current.get(id) ?? 0) === (startedAt.get(id) ?? 0)) {
            next.set(id, list)
          }
        }
        return next
      })
      setAllLoaded(true)
    } catch {
      // Older hosts may not support ?scope=all; per-target refresh still works.
    }
  }, [])
  useEffect(() => {
    const reload = () => { void refresh(targetId) }
    reload()
    window.addEventListener('focus', reload)
    return () => window.removeEventListener('focus', reload)
  }, [targetId, refresh])

  useEffect(() => {
    const reload = () => { void refreshAll() }
    reload()
    window.addEventListener('focus', reload)
    return () => window.removeEventListener('focus', reload)
  }, [refreshAll])

  // Agent switches refresh their own catalog. The full browser explicitly refreshes every agent.
  useEffect(() => {
    if (browser) void refreshAll()
  }, [browser, refreshAll])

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
  const start = useCallback((id: string, mode: SessionContextMode = prefs.defaultContextMode, source?: string | null, folderId?: string, readOnly = false) => {
    const previousId = source === undefined ? selections.get(id) : source
    const previous = previousId && folderId === undefined
      ? drafts.find(row => row.targetId === id && row.id === previousId) ?? catalog.get(id)?.find(row => row.id === previousId)
      : undefined
    const projectSource = previous?.draft ? previous.projectSource : previous?.project ? previous.id : undefined
    const draftId = 'draft:' + requestId()
    const now = Date.now()
    setDrafts(prev => [{
      targetId: id, id: draftId, title: '', projectSource, folderId: folderId ?? previous?.folderId,
      ...((previous?.permission === 'read-only' || readOnly) && { permission: 'read-only' as const }), contextMode: mode, legacy: false, draft: true,
      messageCount: 0, createdAtMs: now, updatedAtMs: now,
    }, ...prev])
    choose(id, draftId)
    return draftId
  }, [choose, prefs.defaultContextMode, selections, drafts, catalog])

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
  const selected = [...drafts, ...(catalog.get(targetId) ?? [])].find(row => row.targetId === targetId && row.id === key)
  const projects = folders.get(targetId) ?? []
  useEffect(() => {
    if (!selected?.draft && !(selected?.legacy && !selected.messageCount)) return
    void loadFolders(targetId).catch(() => {})
  }, [targetId, selected?.draft, selected?.legacy, selected?.messageCount, key, loadFolders])
  const folderFor = (row: WorkSession): WorkSession['project'] => {
    if (row.folderId === '') return { cwd: '' }
    const folder = folders.get(row.targetId)?.find(item => item.id === row.folderId)
    return folder && { id: folder.id, cwd: folder.cwd }
  }
  const source = selected?.projectSource && catalog.get(targetId)?.find(row => row.id === selected.projectSource)
  const confirmed = selected?.confirmedId && catalog.get(targetId)?.find(row => row.id === selected.confirmedId)
  const active: WorkSession | undefined = confirmed && selected ? {
    ...selected, project: confirmed.project, workspace: confirmed.workspace, permission: confirmed.permission, memberPermissions: confirmed.memberPermissions,
  } : selected?.folderId !== undefined ? { ...selected, project: folderFor(selected) }
    : source && selected ? {
      ...selected, project: selected.project ?? source.project,
      permission: Object.hasOwn(selected, 'permission') ? selected.permission : source.permission === 'read-only' ? 'read-only' as const : undefined,
    } : selected
  const started = useRef(false)
  useEffect(() => {
    if (!targetId || started.current || !catalog.has(targetId)) return
    started.current = true
    if (prefs.startNewSession) start(targetId)
  }, [targetId, catalog, prefs.startNewSession, start])

  const sessionId = key === legacySessionId(targetId) || active?.draft ? undefined : key
  const unavailable = Boolean(sessionId && !active || selected?.projectSource && (!source || !source.project))
  const configure = async (access: SessionAccess) => {
    if (!active || creating.current.has(key) || picking.current) throw new Error(t("Settings not saved"))
    if (active.draft && !active.confirmedId) {
      setDrafts(prev => prev.map(row => row.id === key ? { ...row, ...access } : row))
      return
    }
    const saved = await ceteApi.changeSession({ action: 'configure', botId: targetId, sessionId: active.confirmedId ?? key, ...access })
    revisions.current.set(targetId, (revisions.current.get(targetId) ?? 0) + 1)
    setCatalog(prev => new Map(prev).set(targetId, (prev.get(targetId) ?? []).map(row =>
      row.id === saved.id ? { ...row, ...saved, extraCwds: saved.extraCwds, permission: saved.permission, memberPermissions: saved.memberPermissions } : row)))
  }
  /** Preferences of the open session, which also exist before its first message. */
  const prefer = async (fields: Pick<WorkSession, 'reasoningEffort' | 'fast' | 'planMode'>, save: (sessionId: string) => Promise<unknown>) => {
    if (!active || creating.current.has(key)) throw new Error(t("Settings not saved"))
    const change = (row: WorkSession): WorkSession => row.id === key || row.id === active.confirmedId
      ? { ...row, ...fields } : row
    const saved = active.confirmedId ?? (active.draft ? undefined : key)
    if (saved) {
      await save(saved)
      revisions.current.set(targetId, (revisions.current.get(targetId) ?? 0) + 1)
      setCatalog(prev => new Map(prev).set(targetId, (prev.get(targetId) ?? []).map(change)))
    }
    if (active.draft) setDrafts(prev => prev.map(change))
  }
  /** An empty level follows the agent's default. */
  const setEffort = (reasoningEffort: string) => prefer({ reasoningEffort: reasoningEffort || undefined },
    sessionId => ceteApi.changeSession({ action: 'effort', botId: targetId, sessionId, reasoningEffort }))
  const setFast = (fast: boolean) => prefer({ fast },
    sessionId => ceteApi.changeSession({ action: 'fast', botId: targetId, sessionId, fast }))
  const setPlanMode = (planMode: boolean) => prefer({ planMode: planMode || undefined },
    sessionId => ceteApi.changeSession({ action: 'plan', botId: targetId, sessionId, planMode }))
  const createProject = async (botId: string, cwd: string, title: string, permission?: SessionAccess['permission']) =>
    ceteApi.changeSession({
      action: 'create', botId, title, project: { cwd }, permission,
      clientRequestId: requestId(), contextMode: prefs.defaultContextMode,
    })
  const currentKey = useRef(key)
  currentKey.current = key
  const missingFolder = active?.folderId !== undefined && !active.project
  // Directory selection never resumes another conversation. Resolve paths through the host
  // and keep only the registered id in recoverable drafts.
  const openProject = async (path?: string): Promise<string | undefined> => {
    if (picking.current || creating.current.has(key)) return
    picking.current = true
    setSwitching(true)
    try {
      const cwd = path ?? await window.ceteDesktop.chooseFolder()
      if (cwd == null || (path === undefined && !cwd) || key !== currentKey.current) return
      const folder = cwd ? projectAt(await loadFolders(targetId, { action: 'open', cwd, targetId }), cwd) : undefined
      if (cwd && !folder) throw new Error(t("Folder unavailable. Choose another folder."))
      if (key !== currentKey.current) return
      const folderId = folder?.id ?? ''
      if (active?.draft && !active.confirmedId) {
        // Switching folders keeps restrictions but must never transfer a temporary grant.
        const restrictions = Object.entries(active.memberPermissions ?? {}).filter(([, value]) => value === 'read-only')
        setDrafts(prev => prev.map(row => row.id !== key ? row : {
          ...row, projectSource: undefined, project: undefined, workspace: undefined, extraCwds: undefined, folderId,
          permission: active.permission === 'read-only' ? active.permission : undefined,
          memberPermissions: restrictions.length ? Object.fromEntries(restrictions) : undefined,
        }))
      } else return start(targetId, undefined, null, folderId, active?.permission === 'read-only')
    } finally {
      picking.current = false
      setSwitching(false)
    }
  }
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
  const commitDraft = async (submission?: Submission) => {
    if (!active?.draft) return
    if (missingFolder || picking.current) throw new Error(t("Folder unavailable. Choose another folder."))
    if (creating.current.has(key)) throw new Error(t("Confirming the previous message. Send again in a moment."))
    creating.current.add(key)
    setPending(new Set(creating.current))
    try {
      const title = active.title || (submission
        ? (prefs.previewDraftTitle && draftTitle(submission.text)) || t("New session")
        : projectName(active.project?.cwd).slice(0, 160))
      const session = await ceteApi.changeSession({
        project: active.project, workspace: active.workspace, extraCwds: active.extraCwds, permission: active.permission, memberPermissions: active.memberPermissions,
        action: 'create', botId: targetId, title, clientRequestId: key, contextMode: active.contextMode ?? 'standard',
        reasoningEffort: active.reasoningEffort, fast: active.fast, planMode: active.planMode,
      })
      if (!session.id || session.targetId !== targetId || session.legacy) throw new Error(t("Could not create the session"))
      // The server has fixed the mode even if submission fails and the draft must be retried.
      if (active.confirmedId && active.confirmedId !== session.id) throw new Error(t("Could not create the session"))
      setDrafts(prev => prev.map(row => row.id === key ? { ...row, confirmedId: session.id } : row))
      if (!submission) {
        setCatalog(prev => new Map(prev).set(targetId, [{ ...session, messageCount: 0 }, ...(prev.get(targetId) ?? []).filter(item => item.id !== session.id)]))
        return
      }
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
  }
  const sendDraft = active?.draft ? (submission: Submission) => commitDraft(submission) : undefined
  // A draft with custom folders cannot use the source session's file tools.
  const workspaceId = active?.confirmedId ?? (active?.workspace ? sessionId : active?.projectSource ?? sessionId)
  const needsWorkspace = active?.draft && !workspaceId && (active.workspace || active.folderId !== undefined)

  const [composing, setComposing] = useState<{ id: string; title: string }>()
  const titleFor = (row: WorkSession, text: string) => {
    if (!row.draft || row.title || !prefs.previewDraftTitle) return sessionTitle(row)
    return (composing?.id === row.id ? composing.title : draftTitle(text)) || t("New session")
  }
  const pendingIds = new Set(drafts.map(row => row.confirmedId).filter(Boolean))
  const all = [...drafts.map(row => row.folderId !== undefined ? { ...row, project: folderFor(row) } : row.projectSource ? {
    ...row, project: catalog.get(row.targetId)?.find(item => item.id === row.projectSource)?.project,
  } : row), ...[...catalog.values()].flat().filter(row => !pendingIds.has(row.id))]
  const sorted = all.sort((a, b) => Number(pins.has(b.id)) - Number(pins.has(a.id)) ||
    (b.lastAtMs ?? b.updatedAtMs) - (a.lastAtMs ?? a.updatedAtMs))
  return {
    workspaceId, prepareWorkspace: needsWorkspace ? () => commitDraft() : undefined,
    projects, loadFolders, missingFolder, switching,
    operation, setOperation, drafts, selections, catalog, allLoaded, restoreDrafts, configure, setEffort, setFast, setPlanMode, openProject, createProject,
    key, active, discardEmpty, sorted, refresh, refreshAll, start, choose, setMode, save, pin, pins,
    browser, browserScope, setBrowser, openBrowser, titleFor,
    error: failed === targetId && Boolean(targetId), unavailable, pending: pending.has(key),
    onComposingChange: (isComposing: boolean, text: string) => setComposing(isComposing ? { id: key, title: draftTitle(text) } : undefined),
    scope: { key, sessionId, sendDraft },
  }
}
