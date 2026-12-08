import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type {
  BotTeamActivityItem,
  CeteStatusSnapshot,
  CeteStreamEvent,
  MessageRecord,
  ProjectRecord,
  PublicAttachment,
  PublicBotRecord,
  RoomMode,
  SkillRecord,
  ToolStep,
} from '../shared/types.ts'
import { ceteApi, type BotSavePayload, type ProjectCreatePayload } from './api.ts'
import { BotAvatar, CeteLogo, type AvatarState } from './avatars.tsx'
import { BotEditorModal } from './BotEditorModal.tsx'
import { DivingIndicator, formatDuration, MessageActions, ThinkingBlock, ToolSteps } from './chatParts.tsx'
import { ConfigPage, type ConfigPageForm } from './ConfigPage.tsx'
import { Icon } from './icons.tsx'
import { SafeMarkdown } from './markdown.tsx'
import { ProjectCreateModal, ProjectPanel, projectStatusMeta } from './ProjectPanel.tsx'
import { ensureCeteStyles } from './styles.ts'

function useConversationState<T>(id: string, initial: T) {
  const [values, setValues] = useState(new Map<string, T>())
  const setValue = useCallback((update: React.SetStateAction<T>) => {
    setValues(previous => {
      const next = new Map(previous)
      const value = typeof update === 'function'
        ? (update as (value: T) => T)(previous.get(id) ?? initial)
        : update
      if (value === initial) next.delete(id)
      else next.set(id, value)
      return next
    })
  }, [id, initial])
  return [values.get(id) ?? initial, setValue, values] as const
}

const EMPTY_ATTACHMENTS: PublicAttachment[] = []
const EMPTY_HISTORY: MessageRecord[] = []

interface StreamingDraft {
  botId: string
  botName: string
  botColor: string
  botAvatar?: string
  mode: 'chat' | 'agent'
  modelUsed: string
  replyToBotName?: string
  reasoning: string
  text: string
  steps: ToolStep[]
  startedAt: number
  reasoningStartedAt?: number
  textStartedAt?: number
}

interface RelayQueueState {
  currentBotId: string
  queuedBotIds: string[]
  turnIndex: number
  maxTurns: number
}

interface RunState {
  /** Room/bot the run was sent to. */
  targetId: string
  /** Bot currently speaking. */
  speakerId: string
  phase: AvatarState
  label: string
}

const SUGGESTIONS: Record<'chat' | 'agent' | 'room', string[]> = {
  chat: ['帮我评审这段设计的边界条件', '用三句话解释 CAP 定理', '把下面这段话改得更简洁'],
  agent: ['看看当前目录有哪些文件', '帮我找出项目里所有 TODO', '检查 package.json 里的依赖版本'],
  room: ['大家围绕「单体 vs 微服务」互相讨论并收敛结论', '请 @Moby 先评审方案，再 @Lumi 总结要点', '给这个新功能起 5 个名字并互相挑刺'],
}

const ROOM_MODE_META: Record<RoomMode, { label: string; short: string; desc: string; icon: 'relay' | 'repeat' | 'users' }> = {
  relay: { label: '@接力互聊', short: '@接力', desc: '组员可用 @名字 互相接力讨论', icon: 'relay' },
  roundtable: { label: '多轮圆桌', short: '圆桌', desc: '全员多轮碰撞，无补充自动跳过', icon: 'repeat' },
  once: { label: '单轮发言', short: '单轮', desc: '每人依次回答一次', icon: 'users' },
}

function formatTime(ts: number): string {
  if (!ts) return ''
  try {
    const d = new Date(ts)
    const hm = d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
    return d.toDateString() === new Date().toDateString() ? hm : `${d.getMonth() + 1}月${d.getDate()}日 ${hm}`
  } catch {
    return ''
  }
}

function relativeTime(ts?: number): string {
  if (!ts) return ''
  const diff = Date.now() - ts
  if (diff < 60_000) return '刚刚'
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h`
  return `${Math.floor(diff / 86_400_000)}d`
}

function readLastSeen(id: string): number {
  try { return Number(localStorage.getItem(`cete:seen:${id}`) || 0) } catch { return 0 }
}

function writeLastSeen(id: string, ts: number): void {
  try { localStorage.setItem(`cete:seen:${id}`, String(ts)) } catch {}
}

function modeLabel(bot: PublicBotRecord): string {
  return bot.kind === 'room' ? '团队' : bot.mode === 'agent' ? 'Agent · 执行' : 'Chat · 对话'
}

// Keep in sync with the `@media (max-width: 767px)` block in styles.ts.
const NARROW_QUERY = '(max-width: 767px)'

function isNarrowViewport(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(NARROW_QUERY).matches
}

function useNarrowViewport(): boolean {
  const [narrow, setNarrow] = useState(isNarrowViewport)
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const mql = window.matchMedia(NARROW_QUERY)
    const onChange = () => setNarrow(mql.matches)
    onChange()
    mql.addEventListener('change', onChange)
    return () => mql.removeEventListener('change', onChange)
  }, [])
  return narrow
}

function appendUniqueMessage(prev: MessageRecord[], next: MessageRecord): MessageRecord[] {
  const idx = prev.findIndex(m => m.id === next.id)
  if (idx >= 0) {
    const copy = [...prev]
    copy[idx] = next
    return copy
  }
  return [...prev, next]
}

export interface WorkbenchPanelProps {
  configForm?: ConfigPageForm
}

export function WorkbenchPanel({ configForm }: WorkbenchPanelProps = {}) {
  ensureCeteStyles()

  const [status, setStatus] = useState<CeteStatusSnapshot | null>(null)
  const [bots, setBots] = useState<PublicBotRecord[]>([])
  const [skills, setSkills] = useState<SkillRecord[]>([])
  const [projects, setProjects] = useState<ProjectRecord[]>([])
  const [loaded, setLoaded] = useState(false)
  const [selectedId, setSelectedId] = useState<string>('')
  const [selectedProjectId, setSelectedProjectId] = useState<string>('')
  const [projectCreateOpen, setProjectCreateOpen] = useState(false)
  const [messages, setMessages] = useConversationState(selectedId, EMPTY_HISTORY)
  const [historyReady, setHistoryReady] = useConversationState(selectedId, false)
  const [hasEarlier, setHasEarlier] = useConversationState(selectedId, false)
  const [loadingEarlier, setLoadingEarlier] = useConversationState(selectedId, false)
  const [historyError, setHistoryError] = useConversationState(selectedId, '')
  const [search, setSearch] = useState('')
  const [sidebarOpen, setSidebarOpen] = useState(() => !isNarrowViewport())
  const narrow = useNarrowViewport()
  useEffect(() => { setSidebarOpen(!narrow) }, [narrow])
  const selectItem = (id: string) => {
    setAtBottom(true)
    setSelectedProjectId('')
    setSelectedId(id)
    if (narrow) setSidebarOpen(false)
  }
  const selectProject = (id: string) => {
    setSelectedProjectId(id)
    if (narrow) setSidebarOpen(false)
  }
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const [, forceSeen] = useState(0)

  const [composerText, setComposerText] = useConversationState(selectedId, '')
  const [pendingAtts, setPendingAtts] = useConversationState(selectedId, EMPTY_ATTACHMENTS)
  const uploadTargets = useRef(new Set<string>())
  const [uploading, setUploading] = useConversationState(selectedId, false)
  const [dragging, setDragging] = useState(false)
  const [mentionIdx, setMentionIdx] = useState(0)

  const [sending, setSending] = useConversationState(selectedId, false)
  const activeRequests = useRef(new Map<string, { controller: AbortController; runId?: string }>())
  const [run, setRun, runs] = useConversationState<RunState | null>(selectedId, null)
  const [relayQueue, setRelayQueue] = useConversationState<RelayQueueState | null>(selectedId, null)
  const [draft, setDraft] = useConversationState<StreamingDraft | null>(selectedId, null)
  const [globalError, setGlobalError] = useState('')
  const [bannerError, setBannerError] = useConversationState(selectedId, '')
  const [rosterOpen, setRosterOpen] = useState(false)
  const [modeMenuOpen, setModeMenuOpen] = useState(false)

  const [editorMode, setEditorMode] = useState<{ open: boolean; target?: PublicBotRecord | null; defaultKind?: 'bot' | 'room' }>({ open: false })
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null)
  const [atBottom, setAtBottom] = useState(true)

  const [botTab, setBotTab] = useState<'messages' | 'activity'>('messages')
  const [teamActivity, setTeamActivity] = useState<{
    botId: string
    items: BotTeamActivityItem[]
    total: number
    hasMore: boolean
  } | null>(null)
  const [activityLoading, setActivityLoading] = useState(false)
  const [activityError, setActivityError] = useState('')

  const selectedIdRef = useRef<string>('')
  const botTabRef = useRef<'messages' | 'activity'>('messages')
  const loadSeqRef = useRef(new Map<string, number>())
  const scrollAnchor = useRef<{ id: string; element: Element; top: number } | null>(null)
  const activitySeqRef = useRef<number>(0)
  const statusRefreshSeqRef = useRef<number>(0)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const settingsTriggerRef = useRef<HTMLButtonElement | null>(null)
  const settingsCloseBtnRef = useRef<HTMLButtonElement | null>(null)

  selectedIdRef.current = selectedId
  botTabRef.current = botTab
  const selectedProject = selectedProjectId ? projects.find(p => p.id === selectedProjectId) ?? null : null
  const selectedBot = selectedProject ? null : (bots.find(b => b.id === selectedId) ?? null)
  const botById = useMemo(() => new Map(bots.map(b => [b.id, b])), [bots])

  const refreshAll = useCallback(async (keepSelection?: string) => {
    try {
      const [st, list, skillList, projectList] = await Promise.all([
        ceteApi.getStatus(),
        ceteApi.listBots(),
        ceteApi.listSkills().catch(() => [] as SkillRecord[]),
        ceteApi.listProjects().catch(() => [] as ProjectRecord[]),
      ])
      setStatus(st)
      setBots(list)
      setSkills(skillList)
      setProjects(projectList)
      setSelectedId((prev) => {
        const wanted = keepSelection !== undefined ? keepSelection : prev
        if (wanted && list.some(b => b.id === wanted)) return wanted
        return list[0]?.id ?? ''
      })
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoaded(true)
    }
  }, [])

  const refreshSingleProject = useCallback(async (projectId: string) => {
    try {
      const latest = await ceteApi.getProject(projectId)
      setProjects(prev => prev.some(p => p.id === latest.id)
        ? prev.map(p => p.id === latest.id ? latest : p)
        : [latest, ...prev])
    } catch {
      // Ignore transient poll errors
    }
  }, [])

  useEffect(() => {
    if (!selectedProject) return
    if (selectedProject.status !== 'running' && selectedProject.status !== 'queued') return
    const timer = window.setInterval(() => {
      void refreshSingleProject(selectedProject.id)
    }, 1500)
    return () => window.clearInterval(timer)
  }, [selectedProject?.id, selectedProject?.status, refreshSingleProject])

  const handleCreateProject = useCallback(async (payload: ProjectCreatePayload) => {
    const created = await ceteApi.createProject(payload)
    setProjects(prev => [created, ...prev.filter(p => p.id !== created.id)])
    setSelectedProjectId(created.id)
    if (narrow) setSidebarOpen(false)
  }, [narrow])

  const refreshStatusAndSkills = useCallback(async () => {
    const seq = ++statusRefreshSeqRef.current
    try {
      const [st, skillList, botList] = await Promise.all([
        ceteApi.getStatus(),
        ceteApi.listSkills().catch(() => null),
        ceteApi.listBots().catch(() => null),
      ])
      if (statusRefreshSeqRef.current !== seq) return
      setStatus(st)
      if (skillList) setSkills(skillList)
      if (botList) setBots(botList)
    } catch {
      // Non-fatal background refresh after leaving settings; never disrupt active runs
    }
  }, [])

  const openSettings = useCallback(() => {
    setRosterOpen(false)
    setModeMenuOpen(false)
    if (narrow) setSidebarOpen(false)
    setSettingsOpen(true)
  }, [narrow])

  const closeSettings = useCallback(() => {
    setSettingsOpen(false)
    void refreshStatusAndSkills()
    requestAnimationFrame(() => {
      settingsTriggerRef.current?.focus()
    })
  }, [refreshStatusAndSkills])

  const loadMessages = useCallback(async (botId: string, beforeSeq?: number) => {
    const seq = (loadSeqRef.current.get(botId) ?? 0) + 1
    loadSeqRef.current.set(botId, seq)
    const isCurrent = () => loadSeqRef.current.get(botId) === seq
    setHistoryError('')
    setLoadingEarlier(beforeSeq !== undefined)
    try {
      const res = await ceteApi.getMessages(botId, 100, beforeSeq)
      if (!isCurrent()) return
      if (beforeSeq !== undefined && selectedIdRef.current === botId) {
        const element = scrollRef.current?.querySelector('[data-cete-message]')
        if (element) {
          scrollAnchor.current = { id: botId, element, top: element.getBoundingClientRect().top }
          setAtBottom(false)
        }
      }
      setMessages(previous => {
        const byId = new Map(previous.map(message => [message.id, message]))
        for (const message of res.messages) byId.set(message.id, message)
        return [...byId.values()].sort((a, b) => a.seq - b.seq)
      })
      if (beforeSeq !== undefined || !historyReady) setHasEarlier(res.hasMore)
      setHistoryReady(true)
    } catch (err) {
      if (isCurrent()) setHistoryError(err instanceof Error ? err.message : String(err))
    } finally {
      if (isCurrent()) setLoadingEarlier(false)
    }
  }, [setHistoryError, setLoadingEarlier, setMessages, setHasEarlier, setHistoryReady, historyReady])

  const loadTeamActivity = useCallback(async (botId: string) => {
    const seq = ++activitySeqRef.current
    if (!botId) {
      setTeamActivity(null)
      setActivityLoading(false)
      setActivityError('')
      return
    }
    setActivityLoading(true)
    setActivityError('')
    try {
      const res = await ceteApi.getBotTeamActivity(botId, 50)
      if (activitySeqRef.current === seq && selectedIdRef.current === botId && botTabRef.current === 'activity') {
        setTeamActivity({
          botId,
          items: res.items,
          total: res.total,
          hasMore: res.hasMore,
        })
        setActivityLoading(false)
      }
    } catch (err) {
      if (activitySeqRef.current === seq && selectedIdRef.current === botId && botTabRef.current === 'activity') {
        setActivityError(err instanceof Error ? err.message : String(err))
        setActivityLoading(false)
      }
    }
  }, [])

  useEffect(() => { void refreshAll() }, [refreshAll])

  useEffect(() => {
    if (selectedId && !historyReady) void loadMessages(selectedId)
  }, [selectedId, loadMessages, historyReady])

  useEffect(() => {
    if (botTab === 'activity' && selectedBot?.kind === 'bot') {
      void loadTeamActivity(selectedBot.id)
    }
  }, [botTab, selectedBot?.id, selectedBot?.kind, loadTeamActivity])

  useEffect(() => {
    if (settingsOpen) {
      settingsCloseBtnRef.current?.focus()
    }
  }, [settingsOpen])

  // Mark the open conversation as seen.
  useEffect(() => {
    if (!selectedBot) return
    const last = selectedBot.lastMessageAtMs ?? 0
    if (last > readLastSeen(selectedBot.id)) {
      writeLastSeen(selectedBot.id, last)
      forceSeen(n => n + 1)
    }
  }, [selectedBot])

  // Stick to bottom while streaming unless the user scrolled up.
  useLayoutEffect(() => {
    const el = scrollRef.current
    const anchor = scrollAnchor.current
    if (anchor?.id === selectedId && el?.contains(anchor.element)) {
      el.scrollTop += anchor.element.getBoundingClientRect().top - anchor.top
    } else if (el && atBottom) {
      el.scrollTop = el.scrollHeight
    }
    scrollAnchor.current = null
  }, [selectedId, messages.length, draft?.text, draft?.reasoning, draft?.steps.length, atBottom])

  // Autosize composer.
  useLayoutEffect(() => {
    const ta = textareaRef.current
    if (!ta) return
    ta.style.height = 'auto'
    const next = Math.ceil(ta.scrollHeight) + 1
    ta.style.height = `${Math.min(next, 220)}px`
    ta.style.overflowY = next > 220 ? 'auto' : 'hidden'
  }, [composerText, selectedId])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (lightboxUrl) {
          setLightboxUrl(null)
          return
        }
        if (settingsOpen) {
          e.preventDefault()
          closeSettings()
          return
        }
        setRosterOpen(false)
        setModeMenuOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [lightboxUrl, settingsOpen, closeSettings])

  useEffect(() => {
    setRosterOpen(false)
    setModeMenuOpen(false)
    setBotTab('messages')
    activitySeqRef.current += 1
    setTeamActivity(null)
    setActivityLoading(false)
    setActivityError('')
  }, [selectedId])

  const handleQuickRoomMode = async (nextMode: RoomMode) => {
    if (!selectedBot || selectedBot.kind !== 'room' || sending) return
    setModeMenuOpen(false)
    if ((selectedBot.roomMode ?? 'relay') === nextMode) return
    try {
      await ceteApi.saveBot({
        id: selectedBot.id,
        name: selectedBot.name,
        kind: 'room',
        roomMode: nextMode,
        maxTurns: selectedBot.maxTurns ?? 8,
      })
      await refreshAll(selectedBot.id)
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : String(err))
    }
  }

  const insertMention = (name: string) => {
    setComposerText(t => `${t}${t && !/\s$/.test(t) ? ' ' : ''}@${name} `)
    setRosterOpen(false)
    textareaRef.current?.focus()
  }

  const handleScroll = () => {
    const el = scrollRef.current
    if (!el) return
    setAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 80)
  }

  const scrollToBottom = () => {
    const el = scrollRef.current
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
    setAtBottom(true)
  }

  const handleSaveBot = async (payload: BotSavePayload) => {
    const saved = await ceteApi.saveBot(payload)
    await refreshAll(saved.id)
  }

  const handleDeleteBot = async (id: string) => {
    await ceteApi.deleteBot(id)
    await refreshAll('')
  }

  const handleClearMessages = async () => {
    if (!selectedBot || sending || loadingEarlier) return
    if (!window.confirm(`清空「${selectedBot.name}」的全部对话记录？`)) return
    try {
      await ceteApi.clearMessages(selectedBot.id)
      loadSeqRef.current.set(selectedId, (loadSeqRef.current.get(selectedId) ?? 0) + 1)
      setMessages(EMPTY_HISTORY)
      setHasEarlier(false)
      setHistoryError('')
      await refreshAll()
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : String(err))
    }
  }

  const uploadFiles = async (files: FileList | File[]) => {
    const arr = Array.from(files)
    if (!selectedBot || arr.length === 0 || uploadTargets.current.has(selectedId) || activeRequests.current.has(selectedId)) return
    uploadTargets.current.add(selectedId)
    setUploading(true)
    try {
      for (const file of arr) {
        const uploaded = await ceteApi.uploadFile(file)
        setPendingAtts(prev => [...prev, uploaded])
      }
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : String(err))
    } finally {
      uploadTargets.current.delete(selectedId)
      setUploading(false)
    }
  }

  const handleStop = () => {
    const request = activeRequests.current.get(selectedId)
    if (request?.runId) void ceteApi.cancelRun(request.runId).catch(() => {})
    request?.controller.abort()
  }

  const handleSend = async (overrideText?: string) => {
    if (!selectedBot || activeRequests.current.has(selectedId) || uploadTargets.current.has(selectedId)) return
    const text = (overrideText ?? composerText).trim()
    if (!text && pendingAtts.length === 0) return

    const target = selectedBot
    const attIds = pendingAtts.map(a => a.id)
    // Starter suggestions are drafts too until the host confirms receipt.
    const submittedText = overrideText ?? composerText
    if (overrideText !== undefined) setComposerText(overrideText)
    setSending(true)
    setBannerError('')
    setDraft(null)
    setRelayQueue(null)
    setAtBottom(true)
    setRun({ targetId: target.id, speakerId: target.id, phase: 'thinking', label: '准备中…' })

    const request: { controller: AbortController; runId?: string } = { controller: new AbortController() }
    activeRequests.current.set(target.id, request)

    try {
      await ceteApi.sendStream(
        { botId: target.id, text, attachmentIds: attIds },
        (ev: CeteStreamEvent) => {
          if (ev.type === 'run-start') {
            request.runId = ev.runId
            setComposerText(previous => previous === submittedText ? '' : previous)
            setPendingAtts(previous => previous.filter(att => !attIds.includes(att.id)))
            setMessages(prev => appendUniqueMessage(prev, ev.userMessage))
          } else if (ev.type === 'queue-update') {
            setRelayQueue({
              currentBotId: ev.currentBotId,
              queuedBotIds: ev.queuedBotIds,
              turnIndex: ev.turnIndex,
              maxTurns: ev.maxTurns,
            })
          } else if (ev.type === 'bot-start') {
            setDraft({
              botId: ev.botId,
              botName: ev.botName,
              botColor: ev.botColor,
              ...(ev.botAvatar ? { botAvatar: ev.botAvatar } : {}),
              mode: ev.mode,
              modelUsed: ev.modelUsed,
              ...(ev.replyToBotName ? { replyToBotName: ev.replyToBotName } : {}),
              reasoning: '',
              text: '',
              steps: [],
              startedAt: Date.now(),
            })
            setRun({ targetId: target.id, speakerId: ev.botId, phase: 'thinking', label: ev.replyToBotName ? `回应 @${ev.replyToBotName}…` : '正在下潜…' })
          } else if (ev.type === 'reasoning-delta') {
            setDraft(prev => prev ? { ...prev, reasoning: prev.reasoning + ev.delta, reasoningStartedAt: prev.reasoningStartedAt ?? Date.now() } : prev)
            setRun(prev => prev && prev.label !== '深度思考中…' ? { ...prev, phase: 'thinking', label: '深度思考中…' } : prev)
          } else if (ev.type === 'text-delta') {
            setDraft(prev => prev ? { ...prev, text: prev.text + ev.delta, textStartedAt: prev.textStartedAt ?? Date.now() } : prev)
            setRun(prev => prev && prev.label !== '正在回复…' ? { ...prev, phase: 'working', label: '正在回复…' } : prev)
          } else if (ev.type === 'tool-call') {
            setDraft(prev => prev ? { ...prev, steps: [...prev.steps, ev.step] } : prev)
            setRun(prev => prev ? { ...prev, phase: 'working', label: ev.step.name === 'cete_dm' ? '私信同事中…' : `调用 ${ev.step.name}` } : prev)
          } else if (ev.type === 'tool-result') {
            setDraft(prev => prev ? { ...prev, steps: prev.steps.map(s => s.callId === ev.step.callId ? ev.step : s) } : prev)
            setRun(prev => prev ? { ...prev, phase: 'thinking', label: '整理结果…' } : prev)
          } else if (ev.type === 'bot-pass') {
            setDraft(null)
            setRun(prev => prev ? { ...prev, phase: 'thinking', label: `${ev.botName} 无补充，跳过…` } : prev)
          } else if (ev.type === 'bot-done') {
            setDraft(null)
            setMessages(prev => appendUniqueMessage(prev, ev.message))
          } else if (ev.type === 'bot-error') {
            setDraft(null)
            if (ev.message) {
              setMessages(prev => appendUniqueMessage(prev, ev.message!))
            }
          } else if (ev.type === 'run-error') {
            setDraft(null)
            setRelayQueue(null)
            setBannerError(request.runId ? ev.error : `发送未确认，请先检查对话记录。 ${ev.error}`)
          } else if (ev.type === 'run-done') {
            setDraft(null)
            setRelayQueue(null)
          }
        },
        request.controller.signal,
      )
      if (!request.runId) setBannerError(previous => previous || '发送未确认，请先检查对话记录。')
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      if (!request.runId) setBannerError(`发送未确认，请先检查对话记录。 ${message}`)
      else if (!request.controller.signal.aborted) setBannerError(message)
    } finally {
      activeRequests.current.delete(target.id)
      setSending(false)
      setDraft(null)
      setRelayQueue(null)
      setRun(null)
      await refreshAll()
      if (!request.runId) await loadMessages(target.id)
      if (target.kind === 'room' && botTabRef.current === 'activity' && selectedIdRef.current !== target.id) {
        await loadTeamActivity(selectedIdRef.current)
      }
    }
  }

  // ── Derived ──────────────────────────────────────────────────────────────
  const q = search.trim().toLowerCase()
  const matches = (b: PublicBotRecord) => !q || b.name.toLowerCase().includes(q) || b.description.toLowerCase().includes(q)
  const soloBots = bots.filter(b => b.kind === 'bot' && matches(b))
  const rooms = bots.filter(b => b.kind === 'room' && matches(b))

  const roomMembers = selectedBot?.kind === 'room'
    ? selectedBot.memberIds.map(id => botById.get(id)).filter((b): b is PublicBotRecord => Boolean(b))
    : []

  const modelBadgeText = selectedBot
    ? selectedBot.kind === 'room'
      ? `${roomMembers.length} 名成员`
      : selectedBot.modelConfig.source === 'custom'
        ? `Custom · ${selectedBot.modelConfig.model || '未配置'}`
        : selectedBot.modelConfig.provider && selectedBot.modelConfig.model
          ? selectedBot.modelConfig.model
          : status?.defaultSelection
            ? `默认 · ${status.defaultSelection.model}`
            : 'DSH 默认模型'
    : ''

  // @mention autocomplete (rooms only)
  const mentionMatch = selectedBot?.kind === 'room' ? /(^|\s)@([^\s@]*)$/.exec(composerText) : null
  const mentionOptions = mentionMatch
    ? roomMembers.filter(m => m.name.toLowerCase().startsWith((mentionMatch[2] ?? '').toLowerCase()))
    : []
  const applyMention = (name: string) => {
    setComposerText(prev => prev.replace(/(^|\s)@([^\s@]*)$/, `$1@${name} `))
    setMentionIdx(0)
    textareaRef.current?.focus()
  }

  const botStateFor = (id: string): { state: AvatarState; label?: string } => {
    const live = runs.get(id) ?? [...runs.values()].find(other => other?.speakerId === id)
    if (live) return { state: live.phase, label: live.label }
    return { state: 'idle' }
  }

  const avatarFor = (b: PublicBotRecord, size: number, state: AvatarState = 'idle') => (
    <BotAvatar preset={b.avatarPreset} seed={b.id} color={b.avatarColor} letter={b.avatarEmoji} size={size} state={state} />
  )

  const renderRosterItem = (bot: PublicBotRecord) => {
    const live = botStateFor(bot.id)
    const unread = bot.id !== selectedId && (bot.lastMessageAtMs ?? 0) > readLastSeen(bot.id) && (bot.messageCount ?? 0) > 0
    return (
      <div
        key={bot.id}
        role="button"
        tabIndex={0}
        className="cete_item"
        data-selected={bot.id === selectedId}
        data-live={live.state !== 'idle'}
        onClick={() => selectItem(bot.id)}
        onKeyDown={(e) => { if (e.key === 'Enter') selectItem(bot.id) }}
      >
        {avatarFor(bot, 30, live.state)}
        <div className="cete_item_meta">
          <div className="cete_item_name">
            <span>{bot.name}</span>
            {bot.mode === 'agent' && bot.kind === 'bot' ? <span className="cete_agent_mark" title="Agent 模式 · 可调用工具"><Icon name="terminal" size={12} strokeWidth={1.9} /></span> : null}
          </div>
          <div className="cete_item_sub" data-live={live.state !== 'idle'}>
            {live.label ?? (bot.lastMessagePreview || bot.description || '暂无对话')}
          </div>
        </div>
        <div className="cete_item_tail">
          {unread ? <span className="cete_unread" /> : <span className="cete_item_time">{relativeTime(bot.lastMessageAtMs)}</span>}
          <button
            type="button"
            className="cete_icon_btn cete_item_edit"
            title="编辑"
            onClick={(e) => { e.stopPropagation(); setEditorMode({ open: true, target: bot }) }}
          >
            <Icon name="more" size={15} />
          </button>
        </div>
      </div>
    )
  }

  const renderSection = (key: string, title: string, items: PublicBotRecord[], kind: 'bot' | 'room') => (
    <div className="cete_section">
      <div className="cete_section_head">
        <button type="button" className="cete_section_toggle" onClick={() => setCollapsed(c => ({ ...c, [key]: !c[key] }))}>
          <Icon name={collapsed[key] ? 'chevronRight' : 'chevronDown'} size={12} />
          <span>{title}</span>
          <span className="cete_section_count">{items.length}</span>
        </button>
        <button
          type="button"
          className="cete_icon_btn"
          title={kind === 'room' ? '新建团队' : '新建智能体'}
          onClick={() => setEditorMode({ open: true, target: null, defaultKind: kind })}
        >
          <Icon name="plus" size={14} />
        </button>
      </div>
      {!collapsed[key] ? (
        <div className="cete_section_list">
          {items.length === 0 ? <div className="cete_section_empty">{q ? '没有匹配项' : '还没有条目'}</div> : items.map(renderRosterItem)}
        </div>
      ) : null}
    </div>
  )

  const renderBotMessage = (msg: MessageRecord) => {
    const sender = (msg.senderId && botById.get(msg.senderId)) || selectedBot
    const senderName = msg.senderName || sender?.name || 'Bot'
    const failed = msg.status === 'error' || msg.status === 'aborted'
    const meta = [
      msg.modelUsed ? msg.modelUsed.split('/').pop() : '',
      msg.durationMs ? formatDuration(msg.durationMs) : '',
      msg.usage?.outputTokens ? `${msg.usage.outputTokens} tokens` : '',
    ].filter(Boolean).join(' · ')
    return (
      <div key={msg.id} data-cete-message="" className="cete_turn" data-role="bot" data-relay={Boolean(msg.replyToBotName)}>
        <div className="cete_turn_head">
          <BotAvatar
            preset={msg.senderAvatar ?? sender?.avatarPreset}
            seed={msg.senderId || sender?.id || senderName}
            color={msg.senderColor || sender?.avatarColor || '#334155'}
            letter={senderName.slice(0, 1).toUpperCase()}
            size={22}
            animate={false}
          />
          <span className="cete_turn_name">{senderName}</span>
          {msg.modeUsed === 'agent' ? <span className="cete_chip" data-tone="agent">Agent</span> : null}
          {msg.replyToBotName ? (
            <span className="cete_handoff_pill" title={`由 @${msg.replyToBotName} 点名接力`}>
              <Icon name="cornerDownRight" size={11} strokeWidth={2} />
              <span>接力 @{msg.replyToBotName}</span>
            </span>
          ) : null}
          <span className="cete_turn_time">{formatTime(msg.timestampMs)}</span>
        </div>
        <div className="cete_turn_body">
          {msg.reasoning ? <ThinkingBlock text={msg.reasoning} live={false} thinkingMs={msg.thinkingMs} /> : null}
          {msg.steps && msg.steps.length > 0 ? <ToolSteps steps={msg.steps} live={false} /> : null}
          {msg.text ? <SafeMarkdown text={msg.text} /> : null}
          {failed ? (
            <div className="cete_err_line">
              <Icon name="x" size={14} strokeWidth={2.2} />
              <span>{msg.status === 'aborted' ? '已中止' : msg.error || '执行失败'}</span>
            </div>
          ) : null}
          {!failed && msg.mentionedBotNames && msg.mentionedBotNames.length > 0 ? (
            <div className="cete_mentions_bar">
              <span className="cete_mentions_label"><Icon name="relay" size={11} /> 传递给</span>
              {msg.mentionedBotNames.map((name) => {
                const target = bots.find(b => b.kind === 'bot' && b.name.toLowerCase() === name.toLowerCase())
                return (
                  <button
                    key={name}
                    type="button"
                    className="cete_mention_pill"
                    style={target ? { '--cete-pill-c': target.avatarColor } as React.CSSProperties : undefined}
                    title={target ? `点击私信 ${target.name}` : `@${name}`}
                    onClick={() => { if (target) selectItem(target.id) }}
                  >
                    @{name}
                  </button>
                )
              })}
            </div>
          ) : null}
        </div>
        {!failed ? <MessageActions messageId={msg.id} text={msg.text} meta={meta} /> : null}
      </div>
    )
  }

  const renderUserMessage = (msg: MessageRecord) => {
    if (msg.dmFromBotName) {
      const fromBot = msg.dmFromBotId ? botById.get(msg.dmFromBotId) : undefined
      return (
        <div key={msg.id} data-cete-message="" className="cete_turn cete_dm_incoming" data-role="dm">
          <div className="cete_dm_in_card">
            <div className="cete_dm_in_head">
              <BotAvatar
                preset={msg.dmFromAvatar ?? fromBot?.avatarPreset}
                seed={msg.dmFromBotId || msg.dmFromBotName}
                color={msg.dmFromColor || fromBot?.avatarColor || '#4d6bfe'}
                letter={msg.dmFromBotName.slice(0, 1).toUpperCase()}
                size={18}
                animate={false}
              />
              <Icon name="mail" size={12} />
              <span className="cete_dm_in_from">来自同事 <strong>{msg.dmFromBotName}</strong> 的私信</span>
              <span className="cete_turn_time">{formatTime(msg.timestampMs)}</span>
              {fromBot ? (
                <button
                  type="button"
                  className="cete_dm_jump"
                  onClick={() => selectItem(fromBot.id)}
                  title={`切换到 ${fromBot.name} 的对话`}
                >
                  查看对话 <Icon name="arrowRight" size={11} />
                </button>
              ) : null}
            </div>
            {msg.text ? <div className="cete_dm_in_text">{msg.text}</div> : null}
          </div>
        </div>
      )
    }
    return (
      <div key={msg.id} data-cete-message="" className="cete_turn" data-role="user">
        <div className="cete_user_bubble">
          {msg.text ? <div className="cete_user_text">{msg.text}</div> : null}
          {msg.attachments && msg.attachments.length > 0 ? (
            <div className="cete_att_list">
              {msg.attachments.map(att => att.isImage ? (
                <img key={att.id} src={att.url} alt={att.fileName} className="cete_att_img" onClick={() => setLightboxUrl(att.url)} />
              ) : (
                <a key={att.id} href={`${att.url}&download=1`} className="cete_att_chip" download={att.fileName}>
                  <Icon name="file" size={13} /> {att.fileName}
                </a>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    )
  }

  const renderDraft = (d: StreamingDraft) => {
    const speaker = botById.get(d.botId)
    const phase: AvatarState = d.text ? 'working' : 'thinking'
    return (
      <div className="cete_turn" data-role="bot" data-live="true" data-relay={Boolean(d.replyToBotName)}>
        <div className="cete_turn_head">
          <BotAvatar preset={d.botAvatar ?? speaker?.avatarPreset} seed={d.botId} color={d.botColor} letter={d.botName.slice(0, 1)} size={22} state={phase} />
          <span className="cete_turn_name">{d.botName}</span>
          {d.mode === 'agent' ? <span className="cete_chip" data-tone="agent">Agent</span> : null}
          {d.replyToBotName ? (
            <span className="cete_handoff_pill">
              <Icon name="cornerDownRight" size={11} strokeWidth={2} />
              <span>接力 @{d.replyToBotName}</span>
            </span>
          ) : null}
          <span className="cete_turn_time">{d.modelUsed.split('/').pop()}</span>
        </div>
        <div className="cete_turn_body">
          {d.reasoning ? (
            <ThinkingBlock text={d.reasoning} live={!d.text} startedAt={d.reasoningStartedAt} thinkingMs={d.reasoningStartedAt ? (d.textStartedAt ?? Date.now()) - d.reasoningStartedAt : undefined} />
          ) : null}
          {d.steps.length > 0 ? <ToolSteps steps={d.steps} live /> : null}
          {d.text ? (
            <div className="cete_streaming"><SafeMarkdown text={d.text} /><span className="cete_caret" /></div>
          ) : !d.reasoning && d.steps.length === 0 ? (
            <DivingIndicator label={d.mode === 'agent' ? '正在下潜，准备调用工具…' : '正在下潜思考…'} />
          ) : null}
        </div>
      </div>
    )
  }

  const kindKey: 'chat' | 'agent' | 'room' = selectedBot?.kind === 'room' ? 'room' : selectedBot?.mode === 'agent' ? 'agent' : 'chat'
  const showMention = mentionOptions.length > 0
  const isBotActivityTab = Boolean(selectedBot?.kind === 'bot' && botTab === 'activity')
  const activeTeamActivity = teamActivity && selectedBot && teamActivity.botId === selectedBot.id ? teamActivity : null

  const defaultModelValue = !status
    ? '连接中…'
    : status.defaultSelection?.model
      ? status.defaultSelection.model
      : status.hasLlm
        ? 'DSH 默认'
        : '未连接'
  const defaultModelTitle = status?.defaultSelection
    ? `默认模型（DSH 默认）：${status.defaultSelection.provider}/${status.defaultSelection.model}`
    : status?.hasLlm
      ? '默认模型：跟随 DSH 默认'
      : 'DSH LLM 未连接'

  const renderTeamActivity = (bot: PublicBotRecord) => {
    const items = activeTeamActivity?.items ?? []
    return (
      <div className="cete_activity_wrap" role="tabpanel" aria-label={`${bot.name} 的团队动态`}>
        <div className="cete_activity_bar">
          <div className="cete_activity_note">
            <span className="cete_chip">只读</span>
            <span>
              「{bot.name}」在团队里的回复，按时间倒序排列。点开来源房间可查看上下文。
            </span>
          </div>
          <button
            type="button"
            className="cete_btn"
            disabled={activityLoading}
            onClick={() => void loadTeamActivity(bot.id)}
          >
            <Icon name="refresh" size={13} />
            <span>{activityLoading ? '刷新中…' : '刷新'}</span>
          </button>
        </div>

        {activityError ? (
          <div className="cete_banner" style={{ width: '100%', margin: 0 }}>
            <span>{activityError}</span>
            <button type="button" className="cete_btn" onClick={() => void loadTeamActivity(bot.id)}>重试</button>
          </div>
        ) : activityLoading && !activeTeamActivity ? (
          <div className="cete_hero"><DivingIndicator label="正在读取团队动态…" /></div>
        ) : items.length === 0 ? (
          <div className="cete_hero cete_activity_empty">
            {avatarFor(bot, 64, 'idle')}
            <div className="cete_hero_title">暂无团队动态</div>
            <div className="cete_hero_desc">
              {bot.name} 在团队房间发言后，回复会出现在这里。
            </div>
          </div>
        ) : (
          <div className="cete_activity_list">
            {items.map((item) => {
              const failed = item.status === 'error' || item.status === 'aborted'
              const meta = [
                item.modelUsed ? item.modelUsed.split('/').pop() : '',
                item.durationMs ? formatDuration(item.durationMs) : '',
              ].filter(Boolean).join(' · ')
              return (
                <article key={`${item.roomId}:${item.messageId}`} className="cete_activity_card">
                  <div className="cete_activity_head">
                    <div className="cete_activity_room">
                      <BotAvatar
                        preset={item.roomAvatar}
                        seed={item.roomId}
                        color={item.roomColor}
                        letter={item.roomName.slice(0, 1).toUpperCase()}
                        size={20}
                        animate={false}
                      />
                      <span className="cete_activity_room_name">{item.roomName}</span>
                      {!item.isCurrentMember ? (
                        <span className="cete_chip" title="该角色已不在当前房间成员列表中">曾参与</span>
                      ) : null}
                      {item.replyToBotName ? (
                        <span className="cete_handoff_pill" title={`由 @${item.replyToBotName} 点名接力`}>
                          <Icon name="cornerDownRight" size={11} strokeWidth={2} />
                          <span>接力 @{item.replyToBotName}</span>
                        </span>
                      ) : null}
                      <span className="cete_turn_time">{formatTime(item.timestampMs)}</span>
                    </div>
                    <button
                      type="button"
                      className="cete_activity_open_btn"
                      onClick={() => selectItem(item.roomId)}
                      title={`打开来源房间「${item.roomName}」`}
                    >
                      <span>打开来源房间</span>
                      <Icon name="arrowRight" size={12} />
                    </button>
                  </div>
                  <div className="cete_activity_body">
                    {item.text ? <SafeMarkdown text={item.text} /> : null}
                    {failed ? (
                      <div className="cete_err_line">
                        <Icon name="x" size={14} strokeWidth={2.2} />
                        <span>{item.status === 'aborted' ? '已中止' : item.error || '执行失败'}</span>
                      </div>
                    ) : null}
                  </div>
                  {meta ? <div className="cete_activity_meta">{meta}</div> : null}
                </article>
              )
            })}
            {activeTeamActivity?.hasMore ? (
              <div className="cete_activity_more">
                已展示最近 {items.length} 条（共 {activeTeamActivity.total} 条），更早内容请打开对应团队房间查看。
              </div>
            ) : null}
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="cete_shell" data-sidebar={sidebarOpen}>
      {narrow && sidebarOpen ? <div className="cete_scrim" onClick={() => setSidebarOpen(false)} /> : null}
      {/* ── Sidebar ── */}
      <aside className="cete_sidebar">
        <div className="cete_brand" data-window-drag="">
          <span className="cete_brand_logo"><CeteLogo size={26} active={Boolean(run)} /></span>
          <span className="cete_brand_name">鲸集</span>
          <span className="cete_brand_tag">Cete</span>
        </div>

        <button type="button" className="cete_new_btn" onClick={() => setEditorMode({ open: true, target: null, defaultKind: 'bot' })}>
          <Icon name="plus" size={15} />
          <span>新建智能体</span>
        </button>

        <div className="cete_search">
          <Icon name="search" size={14} />
          <input placeholder="搜索" value={search} onChange={e => setSearch(e.target.value)} />
          {search ? <button type="button" className="cete_icon_btn" onClick={() => setSearch('')}><Icon name="close" size={12} /></button> : null}
        </div>

        <div className="cete_sidebar_scroll">
          {renderSection('bots', '智能体', soloBots, 'bot')}
          {renderSection('rooms', '团队', rooms, 'room')}
          <div className="cete_section">
            <div className="cete_section_head">
              <button type="button" className="cete_section_toggle" onClick={() => setCollapsed(c => ({ ...c, projects: !c.projects }))}>
                <Icon name={collapsed.projects ? 'chevronRight' : 'chevronDown'} size={12} />
                <span>项目</span>
                <span className="cete_section_count">{projects.length}</span>
              </button>
              <button
                type="button"
                className="cete_icon_btn"
                title="新建本地项目"
                onClick={() => setProjectCreateOpen(true)}
              >
                <Icon name="plus" size={14} />
              </button>
            </div>
            {!collapsed.projects ? (
              <div className="cete_section_list">
                {projects.filter(p => !q || p.name.toLowerCase().includes(q) || p.goal.toLowerCase().includes(q)).length === 0 ? (
                  <div className="cete_section_empty">{q ? '没有匹配项目' : '还没有项目'}</div>
                ) : projects
                  .filter(p => !q || p.name.toLowerCase().includes(q) || p.goal.toLowerCase().includes(q))
                  .map((proj) => {
                    const stMeta = projectStatusMeta(proj.status)
                    const active = selectedProjectId === proj.id
                    return (
                      <div
                        key={proj.id}
                        className="cete_item"
                        data-active={active}
                        onClick={() => selectProject(proj.id)}
                      >
                        <div className="cete_item_meta">
                          <div className="cete_item_name">
                            <span>{proj.name}</span>
                            <span className="cete_chip" data-tone={stMeta.tone}>{stMeta.label}</span>
                          </div>
                          <div className="cete_item_sub">
                            {proj.rdBotName && proj.qaBotName
                              ? `RD ${proj.rdBotName} · QA ${proj.qaBotName}`
                              : (proj.pauseMessage || proj.goal)}
                          </div>
                        </div>
                      </div>
                    )
                  })}
              </div>
            ) : null}
          </div>
        </div>

        <div className="cete_sidebar_foot">
          <div className="cete_foot_model_row" title={defaultModelTitle}>
            <span className="cete_status_dot" data-ok={Boolean(status?.hasLlm)} />
            <div className="cete_foot_model_info">
              <span className="cete_foot_label">默认模型</span>
              <span className="cete_foot_text">{defaultModelValue}</span>
            </div>
          </div>
          <div className="cete_foot_actions">
            <button
              ref={settingsTriggerRef}
              type="button"
              className="cete_foot_settings_btn"
              title="打开鲸集设置"
              aria-haspopup="dialog"
              aria-expanded={settingsOpen}
              onClick={openSettings}
            >
              <Icon name="settings" size={14} />
              <span>设置</span>
            </button>
            <button type="button" className="cete_icon_btn" title="刷新" onClick={() => { void refreshAll(); if (selectedId) void loadMessages(selectedId) }}>
              <Icon name="refresh" size={14} />
            </button>
          </div>
        </div>
      </aside>

      {/* ── Main ── */}
      <section className="cete_main">
        <header className="cete_header" data-window-drag="">
          <div className="cete_header_left" data-window-drag-controls="">
            <button type="button" className="cete_icon_btn" title={sidebarOpen ? '收起侧栏' : '展开侧栏'} onClick={() => setSidebarOpen(v => !v)}>
              <Icon name="sidebar" size={16} />
            </button>
            {selectedProject ? (
              <>
                <span className="cete_header_title">{selectedProject.name}</span>
                <span className="cete_chip" data-tone={projectStatusMeta(selectedProject.status).tone}>
                  {projectStatusMeta(selectedProject.status).label}
                </span>
              </>
            ) : selectedBot ? (
              <>
                <span className="cete_header_title" title={selectedBot.name}>{selectedBot.name}</span>
                <div className="cete_header_meta">
                  <span className="cete_chip" data-tone={selectedBot.kind === 'room' ? 'room' : selectedBot.mode === 'agent' ? 'agent' : undefined}>
                    {modeLabel(selectedBot)}
                  </span>
                  {selectedBot.kind === 'room' ? (() => {
                    const activeMode: RoomMode = selectedBot.roomMode ?? 'relay'
                    const meta = ROOM_MODE_META[activeMode]
                    return (
                      <div className="cete_pop_anchor">
                        <button
                          type="button"
                          className="cete_mode_pill"
                          data-mode={activeMode}
                          disabled={sending}
                          title="切换团队协作模式"
                          onClick={() => { setModeMenuOpen(v => !v); setRosterOpen(false) }}
                        >
                          <Icon name={meta.icon} size={12} />
                          <span>{meta.short}</span>
                          <Icon name="chevronDown" size={11} />
                        </button>
                        {modeMenuOpen ? (
                          <div className="cete_pop_menu">
                            {(['relay', 'roundtable', 'once'] as RoomMode[]).map((m) => {
                              const info = ROOM_MODE_META[m]
                              return (
                                <button
                                  key={m}
                                  type="button"
                                  className="cete_pop_opt"
                                  data-active={activeMode === m}
                                  onClick={() => void handleQuickRoomMode(m)}
                                >
                                  <span className="cete_pop_opt_title">
                                    <Icon name={info.icon} size={13} />
                                    <span>{info.label}</span>
                                  </span>
                                  <span className="cete_pop_opt_desc">{info.desc}</span>
                                </button>
                              )
                            })}
                          </div>
                        ) : null}
                      </div>
                    )
                  })() : (
                    <>
                      {modelBadgeText ? <span className="cete_chip" data-tone="model">{modelBadgeText}</span> : null}
                      {selectedBot.modelConfig.reasoningEffort ? (() => {
                        const effId = selectedBot.modelConfig.reasoningEffort!
                        const matchedModel = status?.models.find(m =>
                          selectedBot.modelConfig.provider && selectedBot.modelConfig.model
                            ? m.provider === selectedBot.modelConfig.provider && m.id === selectedBot.modelConfig.model
                            : status.defaultSelection && m.provider === status.defaultSelection.provider && m.id === status.defaultSelection.model,
                        )
                        const effLabel = matchedModel?.reasoning?.efforts.find(e => e.id === effId)?.name ?? effId
                        return (
                          <span className="cete_chip" title={`思考程度：${effLabel}`}>
                            <Icon name="brain" size={11} /> {effLabel}
                          </span>
                        )
                      })() : null}
                    </>
                  )}
                  {run ? <span className="cete_chip cete_header_status" role="status">{run.label}</span> : null}
                </div>
              </>
            ) : <span className="cete_header_title">鲸集</span>}
          </div>
          {selectedBot ? (
            <div className="cete_header_actions" data-window-drag-controls="">
              {selectedBot.kind === 'room' ? (
                <div className="cete_pop_anchor">
                  <button
                    type="button"
                    className="cete_member_stack_btn"
                    title="查看成员 · @点名或发起私信"
                    onClick={() => { setRosterOpen(v => !v); setModeMenuOpen(false) }}
                  >
                    <div className="cete_member_stack">
                      {roomMembers.slice(0, 5).map(m => (
                        <span key={m.id} className="cete_member_stack_item">{avatarFor(m, 22, botStateFor(m.id).state)}</span>
                      ))}
                    </div>
                    <span className="cete_member_count">{roomMembers.length}</span>
                  </button>
                  {rosterOpen ? (
                    <div className="cete_roster_pop">
                      <div className="cete_roster_pop_head">
                        <span>团队成员 · {roomMembers.length}</span>
                        <span className="cete_roster_pop_sub">可 @点名 或 直接私信</span>
                      </div>
                      {roomMembers.map(m => (
                        <div key={m.id} className="cete_roster_pop_row">
                          {avatarFor(m, 26, botStateFor(m.id).state)}
                          <div className="cete_roster_pop_info">
                            <div className="cete_roster_pop_name">
                              <span>{m.name}</span>
                              {m.mode === 'agent' ? <span className="cete_chip" data-tone="agent">Agent</span> : null}
                            </div>
                            <div className="cete_roster_pop_desc">{m.description || '团队成员'}</div>
                          </div>
                          <div className="cete_roster_pop_acts">
                            <button type="button" className="cete_mini_btn" title={`在群里 @${m.name}`} onClick={() => insertMention(m.name)}>@</button>
                            <button type="button" className="cete_mini_btn" title={`私信 ${m.name}`} onClick={() => { setRosterOpen(false); selectItem(m.id) }}>
                              <Icon name="mail" size={12} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}
              <details key={selectedBot.id} className="cete_header_more">
                <summary className="cete_icon_btn" aria-label="更多会话操作">⋯</summary>
                <div className="cete_pop_menu">
                  <button type="button" className="cete_pop_opt" onClick={event => {
                    event.currentTarget.closest('details')?.removeAttribute('open')
                    setEditorMode({ open: true, target: selectedBot })
                  }}>编辑</button>
                  <button type="button" className="cete_pop_opt" disabled={sending || loadingEarlier || isBotActivityTab || messages.length === 0} onClick={event => {
                    event.currentTarget.closest('details')?.removeAttribute('open')
                    void handleClearMessages()
                  }}>清空记录</button>
                </div>
              </details>
            </div>
          ) : null}
        </header>

        {selectedProject ? (
          <ProjectPanel
            key={selectedProject.id}
            project={selectedProject}
            onUpdated={(updated) => setProjects(prev => prev.map(p => p.id === updated.id ? updated : p))}
            onDeleted={(deletedId) => {
              setProjects(prev => prev.filter(p => p.id !== deletedId))
              setSelectedProjectId('')
            }}
            onRefresh={refreshSingleProject}
          />
        ) : null}

        {!selectedProject && selectedBot?.kind === 'bot' ? (
          <div className="cete_thread_tabs" role="tablist" aria-label="智能体视图切换">
            <div className="cete_segment">
              <button
                type="button"
                role="tab"
                className="cete_segment_opt"
                aria-selected={botTab === 'messages'}
                data-active={botTab === 'messages'}
                onClick={() => {
                  activitySeqRef.current += 1
                  setActivityLoading(false)
                  setBotTab('messages')
                }}
              >
                <span>消息</span>
              </button>
              <button
                type="button"
                role="tab"
                className="cete_segment_opt"
                aria-selected={botTab === 'activity'}
                data-active={botTab === 'activity'}
                onClick={() => setBotTab('activity')}
              >
                <span>团队动态</span>
                {activeTeamActivity && activeTeamActivity.total > 0 ? (
                  <span className="cete_tab_count">{activeTeamActivity.total}</span>
                ) : null}
              </button>
            </div>
          </div>
        ) : null}

        {selectedBot?.kind === 'room' && sending && run?.targetId === selectedBot.id && relayQueue ? (() => {
          const curBot = botById.get(relayQueue.currentBotId)
          const queuedBots = relayQueue.queuedBotIds.map(id => botById.get(id)).filter((b): b is PublicBotRecord => Boolean(b))
          return (
            <div className="cete_relay_ribbon">
              <div className="cete_relay_chain">
                <span className="cete_relay_pulse" />
                {curBot ? (
                  <span className="cete_relay_active">
                    {avatarFor(curBot, 20, run?.phase ?? 'thinking')}
                    <strong>{curBot.name}</strong>
                    <span className="cete_relay_phase">{run?.label ?? '发言中…'}</span>
                  </span>
                ) : null}
                {queuedBots.length > 0 ? (
                  <>
                    <Icon name="arrowRight" size={12} className="cete_relay_sep" />
                    <span className="cete_relay_queue">
                      <span className="cete_relay_next_label">待接力</span>
                      {queuedBots.slice(0, 4).map(qb => (
                        <span key={qb.id} className="cete_relay_queued_chip" title={`排队中：${qb.name}`}>
                          {avatarFor(qb, 18, 'idle')}
                          <span>{qb.name}</span>
                        </span>
                      ))}
                      {queuedBots.length > 4 ? <span className="cete_relay_more">+{queuedBots.length - 4}</span> : null}
                    </span>
                  </>
                ) : null}
              </div>
              <div className="cete_relay_meta">
                <span className="cete_relay_counter">第 {relayQueue.turnIndex} / {relayQueue.maxTurns} 次</span>
                <button type="button" className="cete_relay_stop" onClick={handleStop} title="停止讨论">
                  <Icon name="stop" size={11} /> 停止
                </button>
              </div>
            </div>
          )
        })() : null}

        {(bannerError || globalError) ? (
          <div className="cete_banner">
            <span>{bannerError || globalError}</span>
            <button type="button" className="cete_icon_btn" onClick={() => { if (bannerError) setBannerError(''); else setGlobalError('') }}><Icon name="close" size={13} /></button>
          </div>
        ) : null}

        {!selectedProject ? (
        <div className="cete_scroll" ref={scrollRef} onScroll={handleScroll}>
          <div className="cete_thread">
            {!loaded ? (
              <div className="cete_hero"><DivingIndicator label="加载中…" /></div>
            ) : !selectedBot ? (
              <div className="cete_hero">
                <BotAvatar preset="pod" seed="pod" color="#1e3a8a" letter="C" size={88} />
                <div className="cete_hero_title">欢迎来到鲸集</div>
                <div className="cete_hero_desc">创建你的第一个智能体或团队，自由指定系统提示词、DSH 模型或自定义端点。</div>
                <button type="button" className="cete_btn cete_btn_primary" onClick={() => setEditorMode({ open: true, target: null, defaultKind: 'bot' })}>
                  <Icon name="plus" size={14} /> 创建智能体
                </button>
              </div>
            ) : isBotActivityTab && selectedBot ? (
              renderTeamActivity(selectedBot)
            ) : !historyReady && messages.length === 0 ? (
              <div className="cete_hero">
                {historyError ? (
                  <><div role="alert">{historyError}</div><button type="button" className="cete_btn" onClick={() => void loadMessages(selectedId)}>重试加载对话</button></>
                ) : <DivingIndicator label="正在加载对话…" />}
              </div>
            ) : messages.length === 0 && !sending ? (
              <div className="cete_hero">
                {avatarFor(selectedBot, 88, run ? 'thinking' : 'idle')}
                <div className="cete_hero_title">{selectedBot.name}</div>
                <div className="cete_hero_desc">
                  {selectedBot.description || (selectedBot.kind === 'room'
                    ? '输入消息让成员轮流发言，或用 @名字 点名。'
                    : (selectedBot.mode === 'agent' ? 'Agent 可以读取和修改工作目录中的文件，也能调用宿主工具。' : 'Chat 可以分析材料并给出建议。需要修改文件时，请选择 Agent。'))}
                </div>
                {selectedBot.kind === 'room' && roomMembers.length > 0 ? (
                  <div className="cete_hero_members">
                    {roomMembers.map(m => (
                      <div key={m.id} className="cete_hero_member_card">
                        <button type="button" className="cete_hero_member_btn" title={`点击在输入框 @${m.name}`} onClick={() => insertMention(m.name)}>
                          {avatarFor(m, 20)}
                          <span>{m.name}</span>
                        </button>
                        <button type="button" className="cete_hero_dm_btn" title={`私信 ${m.name}`} onClick={() => selectItem(m.id)}>
                          <Icon name="mail" size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : null}
                <div className="cete_suggest">
                  {SUGGESTIONS[kindKey].map(s => (
                    <button key={s} type="button" className="cete_suggest_item" onClick={() => void handleSend(s)} disabled={sending}>
                      <Icon name="sparkle" size={13} />
                      <span>{s}</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <>
                {hasEarlier ? (
                  <button type="button" className="cete_btn" disabled={loadingEarlier} onClick={() => void loadMessages(selectedId, messages[0]?.seq)}>
                    {loadingEarlier ? '正在加载…' : '加载更早的消息'}
                  </button>
                ) : null}
                {historyError ? <div role="alert" className="cete_hint">{historyError}</div> : null}
                {messages.map(msg => msg.role === 'user' ? renderUserMessage(msg) : renderBotMessage(msg))}
                {run?.targetId === selectedBot.id && draft ? renderDraft(draft) : sending && run?.targetId === selectedBot.id ? (
                  <div className="cete_turn" data-role="bot"><DivingIndicator label="正在连接…" /></div>
                ) : null}
              </>
            )}
          </div>
        </div>
        ) : null}

        {!selectedProject && !isBotActivityTab && !atBottom && (messages.length > 0 || draft) ? (
          <button type="button" className="cete_jump" onClick={scrollToBottom} title="回到底部">
            <Icon name="arrowDown" size={15} />
          </button>
        ) : null}

        {selectedBot && !isBotActivityTab ? (
          <div className="cete_composer_wrap">
            <div
              className="cete_composer"
              data-drag={dragging}
              onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault()
                setDragging(false)
                if (e.dataTransfer.files?.length) void uploadFiles(e.dataTransfer.files)
              }}
            >
              {showMention ? (
                <div className="cete_mention_pop">
                  {mentionOptions.map((m, i) => (
                    <button
                      key={m.id}
                      type="button"
                      className="cete_mention_opt"
                      data-active={i === mentionIdx % mentionOptions.length}
                      onMouseDown={(e) => { e.preventDefault(); applyMention(m.name) }}
                    >
                      {avatarFor(m, 20)}
                      <span>{m.name}</span>
                      <span className="cete_mention_desc">{m.description}</span>
                    </button>
                  ))}
                </div>
              ) : null}

              {pendingAtts.length > 0 ? (
                <div className="cete_att_list">
                  {pendingAtts.map(att => (
                    <span key={att.id} className="cete_att_chip">
                      <Icon name={att.isImage ? 'image' : 'file'} size={13} />
                      <span>{att.fileName}</span>
                      <button type="button" className="cete_icon_btn cete_icon_btn_xs" disabled={sending} onClick={() => setPendingAtts(prev => prev.filter(x => x.id !== att.id))}>
                        <Icon name="close" size={11} />
                      </button>
                    </span>
                  ))}
                </div>
              ) : null}

              <textarea
                ref={textareaRef}
                className="cete_composer_input"
                rows={1}
                value={composerText}
                onChange={e => { setComposerText(e.target.value); setMentionIdx(0) }}
                onPaste={(e) => {
                  const files = e.clipboardData?.files
                  if (files && files.length > 0) {
                    e.preventDefault()
                    void uploadFiles(files)
                  }
                }}
                onKeyDown={(e) => {
                  if (showMention) {
                    if (e.key === 'ArrowDown') { e.preventDefault(); setMentionIdx(i => i + 1); return }
                    if (e.key === 'ArrowUp') { e.preventDefault(); setMentionIdx(i => (i - 1 + mentionOptions.length) % mentionOptions.length); return }
                    if (e.key === 'Enter' || e.key === 'Tab') {
                      e.preventDefault()
                      const pick = mentionOptions[mentionIdx % mentionOptions.length]
                      if (pick) applyMention(pick.name)
                      return
                    }
                  }
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault()
                    void handleSend()
                  }
                }}
                placeholder={selectedBot.kind === 'room' ? `给「${selectedBot.name}」发消息，@ 点名成员…` : `给 ${selectedBot.name} 发消息…`}
              />

              <div className="cete_composer_foot">
                <div className="cete_composer_tools">
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      if (e.target.files?.length) void uploadFiles(e.target.files)
                      e.target.value = ''
                    }}
                  />
                  <button type="button" className="cete_icon_btn" title="添加附件" disabled={uploading || sending} onClick={() => fileInputRef.current?.click()}>
                    {uploading ? <span className="cete_spinner" /> : <Icon name="paperclip" size={16} />}
                  </button>
                  {selectedBot.kind === 'room' ? (
                    <button type="button" className="cete_icon_btn cete_at_btn" title="点名成员" onClick={() => { setComposerText(t => `${t}${t && !t.endsWith(' ') ? ' ' : ''}@`); textareaRef.current?.focus() }}>
                      @
                    </button>
                  ) : null}
                  <span className="cete_composer_hint">Enter 发送 · Shift+Enter 换行</span>
                </div>
                {sending ? (
                  <button type="button" className="cete_send" data-stop="true" onClick={handleStop} title="停止">
                    <Icon name="stop" size={14} />
                  </button>
                ) : (
                  <button
                    type="button"
                    className="cete_send"
                    disabled={uploading || (!composerText.trim() && pendingAtts.length === 0)}
                    onClick={() => void handleSend()}
                    title="发送"
                  >
                    <Icon name="arrowUp" size={16} strokeWidth={2.2} />
                  </button>
                )}
              </div>
            </div>
          </div>
        ) : null}
      </section>

      {projectCreateOpen ? (
        <ProjectCreateModal
          bots={bots}
          defaultMaxQaReturns={typeof configForm?.state.value?.projectDefaultMaxQaReturns === 'number' ? configForm.state.value.projectDefaultMaxQaReturns : undefined}
          defaultMaxTotalStages={typeof configForm?.state.value?.projectDefaultMaxTotalStages === 'number' ? configForm.state.value.projectDefaultMaxTotalStages : undefined}
          onClose={() => setProjectCreateOpen(false)}
          onCreate={handleCreateProject}
        />
      ) : null}

      {editorMode.open ? (
        <BotEditorModal
          initial={editorMode.target}
          defaultKind={editorMode.defaultKind}
          allBots={bots}
          skills={skills}
          models={status?.models ?? []}
          defaultSelection={status?.defaultSelection ?? null}
          onSave={handleSaveBot}
          onDelete={editorMode.target ? handleDeleteBot : undefined}
          onClose={() => setEditorMode({ open: false })}
        />
      ) : null}

      {settingsOpen ? (
        <div
          className="cete_backdrop"
          onClick={(e) => { if (e.target === e.currentTarget) closeSettings() }}
        >
          <div
            className="cete_modal cete_settings_modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cete-settings-title"
          >
            <div className="cete_modal_head">
              <div className="cete_modal_title_wrap">
                <span id="cete-settings-title" className="cete_modal_title">鲸集设置</span>
                <span className="cete_modal_sub">运行诊断、共享技能库与插件默认参数</span>
              </div>
              <button
                ref={settingsCloseBtnRef}
                type="button"
                className="cete_btn"
                onClick={closeSettings}
              >
                <Icon name="arrowLeft" size={14} />
                <span>返回工作台</span>
              </button>
              <button
                type="button"
                className="cete_icon_btn"
                aria-label="关闭设置"
                title="关闭（Esc）"
                onClick={closeSettings}
              >
                <Icon name="close" size={16} />
              </button>
            </div>
            <div className="cete_modal_body">
              <ConfigPage view="page" form={configForm} />
            </div>
          </div>
        </div>
      ) : null}

      {lightboxUrl ? (
        <div className="cete_backdrop" onClick={() => setLightboxUrl(null)}>
          <img src={lightboxUrl} alt="preview" className="cete_lightbox_img" />
        </div>
      ) : null}
    </div>
  )
}
