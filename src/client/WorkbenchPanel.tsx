import { legacySessionId } from '../shared/sessions/catalog.ts'
import { useWorkbenchPreferences } from './workbenchPreferences.ts'
import { usePersistedDrafts } from './workbench/usePersistedDrafts.ts'
import { useWorkSessions, type WorkSession } from './workbench/useWorkSessions.ts'
import { SessionBrowser, SessionHandoff } from './workbench/SessionBrowser.tsx'
import { useReadReceipts } from './workbench/useReadReceipts.ts'
import { UsageCenter } from './UsageCenter.tsx'
import { displayBotDescription, displayBotName, localize, t, useLocaleRefresh } from './i18n.ts'
import { WorkspaceNav, type MainView } from './WorkspaceNav.tsx'
import { useExpandedReplies } from './replyPreferences.ts'
import { useRunStream } from './useRunStream.ts'
import { HostTools, ScheduleEditor, WorkspaceTools, type WorkspaceTool } from './WorkspaceTools.tsx'
import { TooltipLayer } from './TooltipLayer.tsx'
import { MemoryCenter } from './memory/MemoryCenter.tsx'
import { SaveMemoryModal } from './memory/SaveMemoryModal.tsx'
import { SkillCenter } from './skills/SkillCenter.tsx'
import { SaveSkillModal } from './skills/SaveSkillModal.tsx'
import { BUTLER_DESCRIPTION, BUTLER_NAME, BUTLER_QUICK_PROMPTS, BUTLER_SYSTEM_PROMPT } from '../shared/butler.ts'
import { RelayRibbon } from './RelayRibbon.tsx'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { BotTeamActivityItem, CeteStatusSnapshot, FailedConversation, PublicBotRecord, SkillRecord } from '../shared/types.ts'
import { ceteApi, type BotSavePayload } from './api.ts'
import { BotAvatar } from './avatars.tsx'
import { BotEditorModal } from './BotEditorModal.tsx'
import { DivingIndicator } from './chatParts.tsx'
import { ConfigPage, type ConfigPageForm } from './ConfigPage.tsx'
import { ConfirmDialog } from './ConfirmDialog.tsx'
import { Icon } from './icons.tsx'
import { BotInlineChip, BotMentionProvider, MemberLabel } from './markdown.tsx'
import { ConsultationCard, useConsultations } from './ConsultationCard.tsx'
import { BackgroundTasks, useConversationTasks } from './BackgroundTasks.tsx'
import { TasksInboxPanel, type TaskView } from './TasksInboxPanel.tsx'
import { DeliveryPreview } from './DeliveryPreview.tsx'
import { ProjectDrawer } from './ProjectDrawer.tsx'
import { RoomPatrol } from './RoomPatrol.tsx'
import type { PatrolIssue } from '../shared/types.ts'
import { ensureCeteStyles } from './styles.ts'
import { ApprovalCard, approvalSummary } from './attention/ApprovalCard.tsx'
import { useAttention } from './attention/useAttention.ts'
import { avatarFor, modelLabel, type BotStateFor, type EditorMode } from './workbench/display.tsx'
import { DeliveryQueue } from './workbench/DeliveryQueue.tsx'
import { useConversationState } from './conversation.ts'
import { Guide, RoomExamples } from './workbench/Guide.tsx'
import { MessageComposer, type Arrangement } from './workbench/MessageComposer.tsx'
import { ConversationPanel } from './workbench/ConversationPanel.tsx'
import { TeamActivity } from './workbench/TeamActivity.tsx'
import { SidebarResize } from './workbench/SidebarResize.tsx'
import { ConversationSidebar } from './workbench/ConversationSidebar.tsx'
import { ButlerWizard } from './ButlerWizard.tsx'
import { TaskWelcome } from './workbench/TaskWelcome.tsx'
import { WelcomeTide } from './workbench/WelcomeTide.tsx'
import { ConversationHeader } from './workbench/ConversationHeader.tsx'
import { MessageList } from './workbench/MessageList.tsx'

import { useTaskJump } from './workbench/useTaskJump.ts'
import { usePendingSuggestions } from './workbench/usePendingSuggestions.ts'
const SUGGESTIONS: Record<'chat' | 'agent', string[]> = localize({
  chat: ['帮我评审这段设计的边界条件', '用三句话解释 CAP 定理', '把下面这段话改得更简洁'],
  agent: ['看看当前目录有哪些文件', '帮我找出项目里所有 TODO', '检查 package.json 里的依赖版本'],
})

// Keep in sync with the `@media (max-width: 767px)` block in styles/responsive.ts.
// Prefer chat + preview over keeping the 258px navigation column pinned.
function usePaneLayout(shell: React.RefObject<HTMLDivElement | null>, preview: 'closed' | 'split' | 'wide') {
  const [size, setSize] = useState<'phone' | 'single' | 'split' | 'desktop'>(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 'phone' : 'desktop')
  useLayoutEffect(() => {
    const node = shell.current
    if (!node) return
    const observer = new ResizeObserver(([entry]) => {
      const width = entry?.contentRect.width
      if (width) setSize(width < 768 ? 'phone' : width <= 790 ? 'single' : width <= 790 + 258 ? 'split' : 'desktop')
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [shell])
  const narrow = size === 'phone' || (preview !== 'closed' && size !== 'desktop')
  const covered = preview === 'wide' || (preview === 'split' && (size === 'phone' || size === 'single'))
  const pinned = useState(true)
  const overlay = useState(false)
  const [, setOverlay] = overlay
  useLayoutEffect(() => { setOverlay(false) }, [narrow, setOverlay])
  const [sidebarOpen, setSidebarOpen] = narrow ? overlay : pinned
  return { narrow, covered, sidebarOpen, setSidebarOpen }
}

export interface WorkbenchPanelProps {
  viewer?: import('./workbench/Viewer.tsx').ViewerIdentity
  configForm?: ConfigPageForm
  needsCredential?: boolean
}

const EMPTY_SKILLS: string[] = []
const DEFAULT_ARRANGEMENT: Arrangement = { mode: 'chat' }

export function WorkbenchPanel({ configForm, viewer, needsCredential }: WorkbenchPanelProps = {}) {
  useLocaleRefresh()
  ensureCeteStyles()

  const [status, setStatus] = useState<CeteStatusSnapshot | null>(null)
  const [bots, setBots] = useState<PublicBotRecord[]>([])
  const [skills, setSkills] = useState<SkillRecord[]>([])
  const [loaded, setLoaded] = useState(false)
  const [selectedId, setSelectedId] = useState<string>('')
  useEffect(() => {
    if (selectedId) try { localStorage.setItem('cete.lastTarget', selectedId) } catch { /* In-memory only. */ }
  }, [selectedId])
  const prefs = useWorkbenchPreferences()
  const sessions = useWorkSessions(selectedId, prefs)
  const sessionId = sessions.scope.sessionId
  const archived = sessions.active?.archivedAtMs !== undefined
  const [handoff, setHandoff] = useState(false)
  const expandedReplies = useExpandedReplies()
  const taskView = useRef<TaskView>({ tab: 'inbox', filter: 'all', scroll: 0 })
  const [inboxRequest, setInboxRequest] = useState<{ id?: string }>()
  const [arrangement, setArrangement, , arrangeFor] = useConversationState<Arrangement>(sessions.key, DEFAULT_ARRANGEMENT)
  const [mainView, changeView] = useState<MainView>('chat')
  useEffect(() => { if (mainView !== 'tasks') setInboxRequest(undefined) }, [mainView])
  const memoryCloseGuard = useRef<(() => boolean) | undefined>(undefined)
  const setMainView = useCallback((next: MainView) => {
    if (next !== 'memory' && memoryCloseGuard.current && !memoryCloseGuard.current()) return false
    changeView(next)
    return true
  }, [])
  const [workspaceTool, setWorkspaceTool] = useState<WorkspaceTool | null>(null)
  const [selectedSkillIds, setSelectedSkillIds] = useConversationState(sessions.key, EMPTY_SKILLS)
  const [saveMemoryTarget, setSaveMemoryTarget] = useState<{ messageId?: string; text: string } | null>(null)
  const [saveSkillTarget, setSaveSkillTarget] = useState<{ messageId?: string; text: string } | null>(null)
  const shell = useRef<HTMLDivElement>(null)
  const [preview, setPreview] = useState<'closed' | 'split' | 'wide'>('closed')
  const { narrow, covered, sidebarOpen, setSidebarOpen } = usePaneLayout(shell, preview)
  const [globalError, setGlobalError] = useState('')
  // Keep the original file button mounted for focus restoration when leaving the preview.
  const [drawer, setDrawer] = useState<boolean | 'suspended'>(false)
  const projectDrawerOpen = drawer === true
  const setProjectDrawerOpen = useCallback((value: React.SetStateAction<boolean>) => {
    setDrawer(previous => typeof value === 'function' ? value(previous === true) : value)
  }, [])
  const onPreview = useCallback((open: boolean) => {
    setDrawer(previous => previous && (open ? 'suspended' : true))
    if (open) setBotTab('messages')
  }, [])
  const [patrolTarget, setPatrolTarget] = useState<PatrolIssue>()
  const [modeMenuOpen, setModeMenuOpen] = useState(false)

  const [wizard, setWizard] = useState<'single' | 'team' | null>(null)
  const [editorMode, setEditorMode] = useState<EditorMode>({ open: false })
  const [memoryNotice, setMemoryNotice] = useState('')
  const [memorySettings, setMemorySettings] = useState(false)
  useEffect(() => {
    if (!memoryNotice) return
    const timeout = setTimeout(() => setMemoryNotice(''), 6000)
    return () => clearTimeout(timeout)
  }, [memoryNotice])
  useEffect(() => { setMemoryNotice('') }, [selectedId])
  const [memoryRevision, setMemoryRevision] = useState(0)
  const [keyPrompt, setKeyPrompt] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [initialSettingsTool, setInitialSettingsTool] = useState<'usage' | 'schedule' | 'host' | 'guide' | null>(null)
  const [clearConfirmBot, setClearConfirmBot] = useState<PublicBotRecord | null>(null)
  const [clearingMessages, setClearingMessages] = useState(false)
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null)
  const [atBottom, setAtBottomState] = useState(true)
  const followLatest = useRef(true)
  const lastScrollTop = useRef(0)
  const followFrame = useRef<number | null>(null)
  const setAtBottom = useCallback((value: boolean) => {
    if (followLatest.current === value) return
    followLatest.current = value
    setAtBottomState(value)
  }, [])
  const selectItem = useCallback((id: string) => {
    if (!setMainView('chat')) return
    setJump(undefined)
    setAtBottom(true)
    setBotTab('messages')
    setSelectedId(id)
    if (narrow) setSidebarOpen(false)
    return true
  }, [narrow, setAtBottom, setMainView])

  const teammateLink = (name: string, id?: string) => {
    const bot = bots.find(b => b.kind === 'bot' && (id ? b.id === id : b.name === name))
    return bot ? <BotInlineChip bot={bot} onSelect={selectItem} compact /> : '@' + name
  }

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
  const activitySeqRef = useRef<number>(0)
  const statusRefreshSeqRef = useRef<number>(0)
  const refreshAllSeqRef = useRef<number>(0)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const settingsCloseGuard = useRef<(() => boolean) | undefined>(undefined)
  const settingsTriggerRef = useRef<HTMLButtonElement | null>(null)
  const settingsCloseBtnRef = useRef<HTMLButtonElement | null>(null)

  selectedIdRef.current = selectedId
  botTabRef.current = botTab
  const selectedBot = bots.find(b => b.id === selectedId) ?? null
  const selectedName = displayBotName(selectedBot?.id, selectedBot?.name ?? '')
  const showWelcome = Boolean(selectedBot?.id === 'bot-assistant' &&
    selectedBot.canManageBots && !sessions.active?.project && !sessions.active?.draft && !sessions.active?.archivedAtMs)
  const selectedDescription = displayBotDescription(selectedBot ?? undefined)
  const botById = useMemo(() => new Map(bots.map(b => [b.id, b])), [bots])

  const { pendingSuggestions, refreshPendingSuggestions } = usePendingSuggestions(mainView === 'chat' && !sessions.unavailable && sessions.active?.contextMode !== 'clean' && !sessions.active?.draft ? selectedId : '', sessionId)

  const conversation = useRunStream(selectedId, sessions.scope, selectedBot, scrollRef,
    setAtBottom, !sessions.unavailable, async target => {
      await refreshAll()
      void sessions.refresh(target.id)
      void refreshPendingSuggestions(target.id)
      if (target.kind === 'room' && botTabRef.current === 'activity' && selectedIdRef.current !== target.id) {
        await loadTeamActivity(selectedIdRef.current)
      }
    })
  const { messages, historyReady, historyError, loadingEarlier, scrollAnchor, loadMessages,
    resetHistory, setHistoryRefresh, setComposerText, sending, run, runs, relayQueue, drafts, bannerError,
    setBannerError, stopping } = conversation
  usePersistedDrafts(bots, sessions, conversation)
  const priorDraft = useRef<WorkSession | undefined>(undefined)
  useEffect(() => {
    const previous = priorDraft.current
    priorDraft.current = sessions.active?.draft ? sessions.active : undefined
    if (previous && previous.id !== sessions.key && !previous.title &&
        !conversation.draftTexts.get(previous.id)?.trim() && !conversation.attachmentsById.get(previous.id)?.length &&
        !conversation.uploadTargets.current.has(previous.id)) {
      sessions.discardEmpty(previous.id, previous.targetId)
    }
  }, [sessions.key, sessions.active, sessions.discardEmpty, conversation.draftTexts, conversation.attachmentsById, conversation.uploadTargets])
  const titleFor = (row: WorkSession) => sessions.titleFor(row, conversation.draftTexts.get(row.id) ?? '')
  const openSession = (row: WorkSession) => {
    if (selectItem(row.targetId)) sessions.choose(row.targetId, row.id)
  }
  const startSession = (target: string, text?: string) => {
    if (!selectItem(target)) return
    // A handoff starts clean. Only the explicitly selected text crosses targets.
    const draftKey = sessions.start(target, text ? 'clean' : undefined,
      target === selectedId && !text && sessions.active?.project ? sessions.active.projectSource ?? sessions.active.id : undefined)
    if (text) conversation.setTextForId(draftKey, text)
    setHandoff(false)
    requestAnimationFrame(() => textareaRef.current?.focus())
  }
  const { jump, jumpMissing, startJump, setJump } = useTaskJump(
    selectedId, sessions.key, mainView === 'chat', scrollRef, setAtBottom, conversation,
  )
  const [compactionExpanded, setCompactionExpanded] = useState(false)
  const updateInboxCounts = useCallback((unread: number, active: number) => {
    setStatus(prev => prev && (prev.unreadInboxCount !== unread || prev.activeTasksCount !== active)
      ? { ...prev, unreadInboxCount: unread, activeTasksCount: active } : prev)
  }, [])
  useEffect(() => { setCompactionExpanded(false); setAtBottom(true); setHandoff(false) }, [sessions.key, setAtBottom])

  const refreshAll = useCallback(async (keepSelection?: string) => {
    const seq = ++refreshAllSeqRef.current
    try {
      const [st, list, skillList] = await Promise.all([
        ceteApi.getStatus(),
        ceteApi.listBots(),
        ceteApi.listSkills().catch(() => [] as SkillRecord[]),
      ])
      if (seq !== refreshAllSeqRef.current) return
      setStatus(st)
      setBots(list)
      setSkills(skillList)
      setSelectedId((prev) => {
        const wanted = keepSelection !== undefined ? keepSelection : prev
        if (wanted && list.some(b => b.id === wanted)) return wanted
        if (!prev && keepSelection === undefined) {
          try {
            const saved = localStorage.getItem('cete.lastTarget')
            if (saved && list.some(bot => bot.id === saved)) return saved
          } catch { /* Use the first target on this device. */ }
        }
        return list[0]?.id ?? ''
      })
    } catch (err) {
      if (seq !== refreshAllSeqRef.current) return
      setGlobalError(err instanceof Error ? err.message : String(err))
    } finally {
      if (seq === refreshAllSeqRef.current) setLoaded(true)
    }
  }, [])

  const [openingAssistant, setOpeningAssistant] = useState(false)
  const assistant = bots.find(bot => bot.kind === 'bot' && (bot.id === 'bot-assistant' || bot.canManageBots))
  const openAssistantChat = async () => {
    if (!loaded || openingAssistant) return
    if (assistant) {
      setWorkspaceTool(null)
      selectItem(assistant.id)
      requestAnimationFrame(() => textareaRef.current?.focus())
      return
    }
    if (!setMainView('chat')) return
    setWorkspaceTool(null)
    setBotTab('messages')
    setOpeningAssistant(true)
    try {
      const created = await ceteApi.saveBot({
        name: BUTLER_NAME,
        description: BUTLER_DESCRIPTION,
        avatarPreset: 'orca',
        avatarEmoji: t("助"),
        avatarColor: '#4d6bfe',
        mode: 'agent',
        canManageBots: true,
        systemPrompt: BUTLER_SYSTEM_PROMPT,
      })
      await refreshAll(created.id)
      selectItem(created.id)
      requestAnimationFrame(() => textareaRef.current?.focus())
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : String(err))
    } finally {
      setOpeningAssistant(false)
    }
  }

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
    setProjectDrawerOpen(false)
    setModeMenuOpen(false)
    if (narrow) setSidebarOpen(false)
    setSettingsOpen(true)
  }, [narrow])

  useEffect(() => window.ceteDesktop?.onOpenSettings(openSettings), [openSettings])

  const closeSettings = useCallback(() => {
    if (settingsCloseGuard.current && !settingsCloseGuard.current()) return false
    setSettingsOpen(false)
    setMemorySettings(false)
    void refreshStatusAndSkills()
    requestAnimationFrame(() => {
      // Do not steal focus if the reader already moved to another control.
      if (document.activeElement === document.body) settingsTriggerRef.current?.focus()
    })
    return true
  }, [refreshStatusAndSkills])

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
    if (botTab === 'activity' && selectedBot?.kind === 'bot') {
      void loadTeamActivity(selectedBot.id)
    }
  }, [botTab, selectedBot?.id, selectedBot?.kind, loadTeamActivity])

  useEffect(() => {
    if (!settingsOpen) return
    const close = settingsCloseBtnRef.current
    close?.focus()
    const dialog = close?.closest<HTMLElement>('[role="dialog"]')
    if (!dialog) return
    const trap = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || dialog.querySelector('[role="alertdialog"]')) return
      const buttons = Array.from(dialog.querySelectorAll<HTMLElement>(
        'button:enabled, input:enabled, textarea:enabled, select:enabled, a[href], summary',
      )).filter(el => el.tabIndex >= 0 && el.getClientRects().length)
      const first = buttons[0]
      const last = buttons.at(-1)
      if (event.shiftKey ? document.activeElement === first : document.activeElement === last) {
        event.preventDefault()
        const destination = event.shiftKey ? last : first
        destination?.focus()
      }
    }
    dialog.addEventListener('keydown', trap)
    return () => dialog.removeEventListener('keydown', trap)
  }, [settingsOpen])

  useLayoutEffect(() => () => {
    if (followFrame.current !== null) {
      cancelAnimationFrame(followFrame.current)
      followFrame.current = null
    }
  }, [sessions.key, botTab])

  // Follow arriving content until the reader moves up. Restore the anchor when prepending history.
  useLayoutEffect(() => {
    const el = scrollRef.current
    const anchor = scrollAnchor.current
    scrollAnchor.current = null
    if (!el) return
    if (anchor?.id === sessions.key && el.contains(anchor.element)) {
      el.scrollTop += anchor.element.getBoundingClientRect().top - anchor.top
      lastScrollTop.current = el.scrollTop
    } else if (followLatest.current && followFrame.current === null) {
      followFrame.current = requestAnimationFrame(() => {
        followFrame.current = null
        if (!followLatest.current || scrollRef.current !== el) return
        el.scrollTop = el.scrollHeight
        lastScrollTop.current = el.scrollTop
      })
    }
  }, [sessions.key, messages.length, drafts, atBottom, botTab, expandedReplies, mainView])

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
        setProjectDrawerOpen(false)
        setBotTab('messages')
        setModeMenuOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [lightboxUrl, settingsOpen, closeSettings])

  useEffect(() => {
    setProjectDrawerOpen(false)
    setModeMenuOpen(false)
    setBotTab('messages')
    activitySeqRef.current += 1
    setTeamActivity(null)
    setActivityLoading(false)
    setActivityError('')
  }, [selectedId])

  useEffect(() => {
    if (patrolTarget?.conversationId === selectedId) setProjectDrawerOpen(true)
    else setPatrolTarget(undefined)
  }, [patrolTarget, selectedId])
  useEffect(() => {
    if (!projectDrawerOpen) setPatrolTarget(undefined)
  }, [projectDrawerOpen])

  const insertMention = (name: string) => {
    setComposerText(t => `${t}${t && !/\s$/.test(t) ? ' ' : ''}@${name} `)
    setProjectDrawerOpen(false)
    textareaRef.current?.focus()
  }

  const handleScroll = () => {
    const el = scrollRef.current
    if (!el) return
    const top = el.scrollTop
    const movedUp = top < lastScrollTop.current
    lastScrollTop.current = top
    // Collapsing a reasoning block can clamp scrollTop while still at the bottom.
    if (el.scrollHeight - top - el.clientHeight <= 4) {
      setAtBottom(true)
    } else if (movedUp) {
      setAtBottom(false)
    }
  }

  const scrollToBottom = () => {
    const el = scrollRef.current
    if (el) {
      el.scrollTop = el.scrollHeight
      lastScrollTop.current = el.scrollTop
    }
    setAtBottom(true)
  }

  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const desktop = /Windows.*Electron\//.test(navigator.userAgent)

    // On Windows Desktop a wheel tick can restore a stale position even after
    // Page Down or a jump to the latest message. Start from the visible offset.
    const wheel = (event: WheelEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey ||
        event.shiftKey || !event.deltaY || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return
      for (const node of event.composedPath()) {
        if (node === el) break
        if (!(node instanceof HTMLElement) || node.scrollHeight <= node.clientHeight) continue
        // Let native scrolling handle reasoning, tool output and text editors.
        if (/^(auto|scroll)$/.test(getComputedStyle(node).overflowY) &&
          (event.deltaY < 0 ? node.scrollTop > 0 : node.scrollTop + node.clientHeight < node.scrollHeight - 1)) return
      }
      if (event.deltaY < 0 && el.scrollTop > 0) setAtBottom(false)
      if (!desktop || !event.cancelable) return
      const scale = event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? el.clientHeight
        : event.deltaMode === WheelEvent.DOM_DELTA_LINE ? parseFloat(getComputedStyle(el).lineHeight) || 16 : 1
      event.preventDefault()
      el.scrollBy({ top: event.deltaY * scale, behavior: 'instant' })
    }
    el.addEventListener('wheel', wheel, { passive: !desktop })
    return () => el.removeEventListener('wheel', wheel)
  }, [mainView, setAtBottom])

  const handleSaveBot = async (payload: BotSavePayload) => {
    const saved = await ceteApi.saveBot(payload)
    await refreshAll(editorMode.permissions ? undefined : saved.id)
  }

  const handleDeleteBot = async (id: string, deleteWorkspace = false) => {
    await ceteApi.deleteBot(id, deleteWorkspace)
    await refreshAll('')
  }

  const handleClearMessages = () => {
    if (!selectedBot || sending || loadingEarlier || archived || sessions.active?.draft) return
    setClearConfirmBot(selectedBot)
  }

  const confirmClearMessages = async () => {
    if (!clearConfirmBot || sending || loadingEarlier) return
    setClearingMessages(true)
    try {
      await ceteApi.clearMessages(clearConfirmBot.id, sessionId)
      void sessions.refresh(clearConfirmBot.id)
      resetHistory()
      setClearConfirmBot(null)
      await refreshAll()
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : String(err))
    } finally {
      setClearingMessages(false)
    }
  }

  // ── Derived ──────────────────────────────────────────────────────────────
  const roomMembers = selectedBot?.kind === 'room'
    ? selectedBot.memberIds.map(id => botById.get(id)).filter((b): b is PublicBotRecord => Boolean(b))
    : []

  const attention = useAttention([...runs.values()].filter(Boolean).length, () => {
    void refreshAll()
    void sessions.refresh(selectedIdRef.current)
  })
  const isLegacy = (failure: { targetId: string; sessionId: string }) => failure.sessionId === legacySessionId(failure.targetId)
  const failureUnread = (failure: FailedConversation) => unread({
    id: isLegacy(failure) ? failure.targetId : failure.sessionId, lastMessageAtMs: failure.atMs, messageCount: 1,
  })
  const openAttention = (target: string, session?: string) => {
    if (selectItem(target)) sessions.choose(target, session ?? legacySessionId(target))
  }
  const hereApprovals = attention.approvals.filter(item => item.botId === selectedId || item.targetId === selectedId)
  const waitingCalls = new Set(attention.approvals.map(item => item.callId).filter((id): id is string => Boolean(id)))
  const waitingHere = (id?: string) => attention.approvals.some(item => item.targetId === selectedId && item.botId === id)

  const botStateFor: BotStateFor = id => {
    const approval = attention.approvals.find(item => item.botId === id || item.targetId === id)
    if (approval) return { state: 'waiting', label: approvalSummary(approval), need: 'approval' }
    for (const current of runs.values()) {
      const sender = current?.consultations?.get(id)
      if (sender) return { state: 'working', label: t("正在处理 {name} 的私信…", { name: sender }) }
    }
    const speaking = [...runs.values()].flatMap(other => other?.speakers?.get(id) ?? [])
    const live = speaking.find(speaker => !speaker.waiting) ?? [...runs.values()].find(other => other?.targetId === id) ?? speaking[0]
    if (live) return { state: live.waiting ? 'waiting' : live.phase, label: live.label }
    if (attention.running.includes(id)) return { state: 'working', label: t("正在工作") }
    if (unseenFailures.some(failure => failure.targetId === id)) return { state: 'failed', label: t("回复失败"), need: 'failed' }
    // After it was seen, only the latest conversation keeps the mark. Older failures are history.
    const last = attention.failures.filter(failure => failure.targetId === id).sort((a, b) => b.atMs - a.atMs)[0]
    if (last && !sessions.sorted.some(row => row.targetId === id && (row.lastAtMs ?? 0) > last.atMs)) return { state: 'failed', note: t("上次回复失败") }
    return { state: 'idle' }
  }

  const fillExample = sending || conversation.composerText.trim() || conversation.pendingAtts.length || conversation.uploading || selectedSkillIds.length
    ? undefined : (text: string, mode: Arrangement['mode'] = 'chat') => {
      setMainView('chat')
      setArrangement({ mode })
      setComposerText(text)
      requestAnimationFrame(() => textareaRef.current?.focus())
    }
  // Relay and recovery states need a separate banner. In a DM, progress lives in the turn itself.
  const showRibbon = Boolean(sending && run && (selectedBot?.kind !== 'bot' || relayQueue || run.waiting || run.recovering))
  // One place to stop, for agents and rooms alike.
  const inlineStop = Boolean(sending && run && !run.recovering)
  const isBotActivityTab = Boolean(selectedBot?.kind === 'bot' && botTab === 'activity')
  const conversationTasks = useConversationTasks(
    mainView === 'chat' && selectedBot && !sessions.active?.draft && !sessions.unavailable ? selectedId : '',
    projectDrawerOpen, sending, messages.at(-1)?.id, loadMessages, refreshAll, refreshPendingSuggestions, sessionId,
  )
  const receivingDm = [...runs.values()].some(r => r?.consultations?.has(selectedId))
  const consultations = useConsultations(
    mainView === 'chat' && selectedBot?.kind === 'bot' ? selectedBot.id : undefined, receivingDm,
  )
  const queuesBehindDm = (receivingDm || consultations.length > 0)
    && selectedBot?.mode === 'agent' && selectedBot.modelConfig?.source !== 'custom'
  const canRead = !covered && mainView === 'chat' && !(isBotActivityTab && narrow) && atBottom && historyReady && !historyError &&
    !settingsOpen && !editorMode.open && !wizard && !workspaceTool && !saveMemoryTarget && !saveSkillTarget &&
    !keyPrompt && !clearConfirmBot && !lightboxUrl && !(narrow && (sidebarOpen || projectDrawerOpen))
  const unread = useReadReceipts(sessionId ?? selectedId, messages.at(-1)?.timestampMs ?? 0,
    canRead && !sessions.unavailable && !sessions.active?.draft && !sessions.browser && !handoff, scrollRef)
  const isSessionUnread = (row: WorkSession) => prefs.showUnread && !row.draft && row.archivedAtMs === undefined &&
    unread({ id: row.legacy ? row.targetId : row.id, lastMessageAtMs: row.lastAtMs, messageCount: row.messageCount })
  const unseenFailures = attention.failures.filter(failure => botById.has(failure.targetId) && failureUnread(failure))
  const unreadTargets = new Set(sessions.sorted.filter(isSessionUnread).map(row => row.targetId))
  const isUnread = (bot: PublicBotRecord) => prefs.showUnread && (unread(bot) || unreadTargets.has(bot.id))
  const activeTeamActivity = teamActivity && selectedBot && teamActivity.botId === selectedBot.id ? teamActivity : null

  return (
    <BotMentionProvider bots={bots} onSelectBot={selectItem}>
    <div className="cete_shell" {...prefs.attributes} ref={shell} data-sidebar={sidebarOpen} data-narrow={narrow}
      onKeyDownCapture={event => {
        if (event.key === 'Escape' && CSS.supports('selector(select:open)') && event.target instanceof Element &&
          event.target.closest('select:open')) event.stopPropagation()
      }}>
      {narrow && sidebarOpen ? <div className="cete_scrim" onClick={() => setSidebarOpen(false)} /> : null}
      {/* ── Sidebar ── */}
      <ConversationSidebar sessions={sessions} titleFor={titleFor} openSession={openSession} startSession={startSession} settingsOpen={settingsOpen} selectedId={selectedId} bots={bots}
        isUnread={isUnread} isSessionUnread={isSessionUnread} settingsTriggerRef={settingsTriggerRef} viewer={viewer}
        statusSummary={needsCredential ? t("未配置密钥") : status?.defaultSelection ? modelLabel(status.defaultSelection.model) : undefined}
        statusTone={needsCredential ? 'warn' : 'ok'}
        onCollapseSidebar={() => setSidebarOpen(false)}
        onBrandAction={action => {
          if (action === 'agent') setEditorMode({ open: true, target: null, defaultKind: 'bot' })
          else if (action === 'team') setWizard('team')
          else if (action === 'market') setWizard('single')
          else if (action === 'skills') { if (setMainView('skills')) { setWorkspaceTool(null); if (narrow) setSidebarOpen(false) } }
          else if (action === 'usage' || action === 'schedule' || action === 'guide') {
            setInitialSettingsTool(action)
            setSettingsOpen(true)
          }
        }}
        botStateFor={botStateFor} selectItem={selectItem} setEditorMode={setEditorMode}
        openSettings={() => { setInitialSettingsTool(null); openSettings() }} unreadInboxCount={status?.unreadInboxCount ?? 0}
        openInbox={id => {
          if (!setMainView('tasks')) return
          setWorkspaceTool(null)
          if (narrow) setSidebarOpen(false)
          taskView.current = { tab: 'inbox', filter: 'all', scroll: 0, expanded: id }
          setInboxRequest({ id })
        }}
        onRefresh={() => { void refreshAll(); if (selectedId) { void sessions.refresh(selectedId); void loadMessages(selectedId) } }}
        conversation={conversation}>
        <WorkspaceNav
          canStart={Boolean(selectedBot)} onStart={() => startSession(selectedId)} onFind={() => sessions.setBrowser(true)}
          onMarket={() => setWizard('single')} onAgent={() => setEditorMode({ open: true, target: null, defaultKind: 'bot' })} onTeam={() => setWizard('team')}
          assistantActive={Boolean(selectedBot?.canManageBots)}
          assistantMissing={loaded && !assistant}
          openingAssistant={!loaded || openingAssistant}
          openAssistantChat={openAssistantChat}
          mainView={mainView}
          setMainView={v => { if (!setMainView(v)) return; setWorkspaceTool(null); if (narrow) setSidebarOpen(false) }}
          workspaceTool={workspaceTool}
          needCount={attention.approvals.length + unseenFailures.length}
          unreadInboxCount={status?.unreadInboxCount ?? 0}
          activeTasksCount={status?.activeTasksCount ?? 0}
        />
        <RoomPatrol botById={botById} onOpen={id => {
          setProjectDrawerOpen(false)
          selectItem(id)
        }} onSelect={issue => {
          selectItem(issue.conversationId)
          setPatrolTarget({ ...issue })
        }} />
      </ConversationSidebar>

      {!narrow && <SidebarResize split={preview !== 'closed'} />}

      {/* ── Main ── */}
      <DeliveryPreview sessionId={sessions.active?.projectSource ?? sessionId} view={mainView + sessions.key} onPreview={onPreview} onLayout={setPreview}>
      <section className="cete_main" data-drawer-suspended={drawer === 'suspended'}>
        <ConversationHeader archived={archived} hasUnread={!sidebarOpen && bots.some(bot => isUnread(bot) || botStateFor(bot.id).need)} onCreateWithButler={() => setWizard('single')} sidebarOpen={sidebarOpen} projectDrawerOpen={projectDrawerOpen}
          isBotActivityTab={isBotActivityTab} modeMenuOpen={modeMenuOpen}
          setSidebarOpen={setSidebarOpen} setModeMenuOpen={setModeMenuOpen}
          setProjectDrawerOpen={setProjectDrawerOpen}
          setCompactionExpanded={setCompactionExpanded} selectedName={selectedName}
          roomMembers={roomMembers} selectedBot={selectedBot}
          sessions={mainView === 'chat' ? sessions : undefined}
          sessionTitle={sessions.active ? titleFor(sessions.active) : ''}
          onNewSession={() => startSession(selectedId)}
          onHandoff={() => setHandoff(true)}
          activityCount={activeTeamActivity?.total ?? 0}
          onToggleActivity={() => {
            if (isBotActivityTab) {
              activitySeqRef.current += 1
              setActivityLoading(false)
              setBotTab('messages')
            } else setBotTab('activity')
          }}
          botStateFor={botStateFor} setEditorMode={setEditorMode}
          handleClearMessages={handleClearMessages} refreshAll={refreshAll}
          conversation={conversation} />

        {mainView === 'guide' ? (
          <Guide bot={selectedBot} members={roomMembers} fill={fillExample}
            room={bots.find(bot => bot.kind === 'room' && bot.memberIds.length >= 2)} selectRoom={selectItem} actions={{
            chat: () => setMainView('chat'),
            team: () => setWizard('team'),
            workspace: () => setEditorMode({ open: true, target: selectedBot, workspace: true }),
            tasks: () => setMainView('tasks'),
            memory: () => setMainView('memory'),
            skills: () => setMainView('skills'),
            schedule: () => setWorkspaceTool('schedule'),
            host: () => setWorkspaceTool('host'),
          }} />
        ) : mainView === 'usage' ? (
          <UsageCenter bots={bots} onClose={() => setMainView('chat')} />
        ) : mainView === 'memory' ? (
          <MemoryCenter
            closeGuard={memoryCloseGuard}
            onOpenConversation={selectItem}
            bots={bots}
            conversation={selectedBot}
            onSettings={() => { setMemorySettings(true); openSettings() }}
            revision={memoryRevision}
            onEditBot={bot => setEditorMode({ open: true, target: bot, memory: true })}
            onClose={() => setMainView('chat')}
            onChanged={() => {
              void refreshStatusAndSkills()
              void refreshPendingSuggestions(selectedIdRef.current)
            }}
          />
        ) : mainView === 'skills' ? (
          <SkillCenter
            skills={skills}
            bots={bots}
            onChanged={() => void refreshStatusAndSkills()}
            onClose={() => setMainView('chat')}
          />
        ) : mainView === 'tasks' ? (
          <TasksInboxPanel
            bots={bots}
            view={taskView} inboxRequest={inboxRequest}
            approvals={attention.approvals} failures={unseenFailures} decide={attention.decide} openAttention={openAttention}
            onJump={item => {
              if (!item.conversationId) return
              selectItem(item.conversationId)
              sessions.choose(item.conversationId, item.sessionId ?? legacySessionId(item.conversationId))
              startJump(item)
            }}
            onSelectBot={(id) => {
              selectItem(id)
              setMainView('chat')
            }}
            onClose={() => setMainView('chat')}
            onUnreadChange={updateInboxCounts}
          />
        ) : (
        <div className="cete_main_split">
        <div className="cete_main_chat_col">
        {consultations.length > 0 ? (
          <div className="cete_consult_list">
            {consultations.map(task => (
              <ConsultationCard
                key={task.id} task={task} requester={botById.get(task.requesterId)}
                origin={botById.get(task.conversationId)} onSelect={selectItem}
              />
            ))}
          </div>
        ) : null}

        {selectedBot && run && showRibbon ? (
          <RelayRibbon queue={relayQueue} waitingHere={waitingHere}
            run={!relayQueue && waitingHere(run.speakerId) ? { ...run, phase: 'waiting', label: t("等你批准") } : run}
            bots={botById} stopping={stopping} />
        ) : null}

        {jump && jumpMissing && (
          <div className="cete_result_missing" role="status">
            <span>{jump.fromResults ? t("会话中未找到原消息，成果仍保留在群聊面板。") : t("会话中未找到原消息，收件箱仍可查看通知。")}</span>
            <button type="button" className="cete_text_action" onClick={() => {
              if (jump.fromResults) {
                setJump(undefined)
                setPatrolTarget(undefined)
                setProjectDrawerOpen(true)
                return
              }
              taskView.current.expanded = jump.id
              setJump(undefined)
              setMainView('tasks')
            }}>{jump.fromResults ? t("群聊面板") : t("返回收件箱")}</button>
            <button type="button" className="cete_icon_btn" aria-label={t("关闭")} onClick={() => setJump(undefined)}>
              <Icon name="close" size={14} />
            </button>
          </div>
        )}
        {(bannerError || globalError) ? (
          <div className="cete_banner">
            <span>{bannerError || globalError}</span>
            <button type="button" className="cete_icon_btn" onClick={() => { if (bannerError) setBannerError(''); else setGlobalError('') }}><Icon name="close" size={13} /></button>
          </div>
        ) : null}

        {true ? (
        <div
          className="cete_scroll"
          ref={scrollRef}
          onScroll={handleScroll}
        >
          <div className="cete_thread">
            {!loaded ? (
              <div className="cete_hero"><DivingIndicator label={t("加载中…")} /></div>
            ) : !selectedBot ? (
              <div className="cete_hero">
                <WelcomeTide><BotAvatar preset="pod" seed="pod" color="#1e3a8a" letter="C" size={72} animate /></WelcomeTide>
                <div className="cete_hero_title">{t("欢迎来到 Cete")} </div>
                <div className="cete_hero_desc">{t("先创建一位助手，或请管家帮你组建团队。")}</div>
                <button type="button" className="cete_btn cete_btn_primary" onClick={() => setEditorMode({ open: true, target: null, defaultKind: 'bot' })}>
                  <Icon name="plus" size={14} /> {t("创建智能体")}
                </button>
                <button type="button" className="cete_text_action" onClick={() => setWizard('team')}>{t("组建团队")}</button>
              </div>
            ) : sessions.unavailable ? (
              <div className="cete_hero">
                {sessions.error ? t("会话列表无法加载") : t("会话不可用")}
                <button type="button" className="cete_btn" onClick={() => sessions.setBrowser(true)}>{t("切换会话")}</button>
              </div>
            ) : !historyReady && messages.length === 0 ? (
              <div className="cete_hero">
                {historyError ? (
                  <><div role="alert">{historyError}</div><button type="button" className="cete_btn" onClick={() => void loadMessages(selectedId)}>{t("重试加载对话")}</button></>
                ) : <DivingIndicator label={t("正在加载对话…")} />}
              </div>
            ) : messages.length === 0 && !sending ? (
              <div className="cete_hero">
                <WelcomeTide>{avatarFor(selectedBot, 72, botStateFor(selectedBot.id).state, true)}</WelcomeTide>
                <div className="cete_hero_title">{showWelcome ? t("今天想完成什么？") : selectedName}</div>
                {sessions.active?.draft && <div className="cete_session_modes">
                  <div className="cete_segment">
                    {(['standard', 'clean'] as const).map(mode => <button type="button" key={mode} disabled={sessions.pending || Boolean(sessions.active?.confirmedId)}
                      className="cete_segment_opt" data-active={sessions.active?.contextMode === mode}
                      aria-pressed={sessions.active?.contextMode === mode} onClick={() => sessions.setMode(mode)}>
                      {mode === 'clean' ? t("全新上下文") : t("标准")}
                    </button>)}
                  </div>
                  <small>{sessions.active.contextMode === 'clean'
                    ? t("不带旧消息，关闭长期记忆读写。工作目录仍然共用。") : t("不带旧消息，可使用当前对象有权读取的长期记忆。")}</small>
                </div>}
                <div className="cete_hero_desc">
                  {showWelcome ? t("直接告诉我目标，或从一件小事开始。") : selectedDescription || (selectedBot.kind === 'room'
                    ? t("直接发给大家，或点头像邀请成员发言。")
                    : (selectedBot.mode === 'agent' ? t("Agent 按执行权限使用文件和宿主工具。可在高级设置中调整。") : t("Chat 可以分析材料并给出建议。需要修改文件时，请选择 Agent。")))}
                </div>
                {selectedBot.kind === 'room' && roomMembers.length > 0 ? (
                  <div className="cete_hero_members">
                    {roomMembers.map(m => (
                      <div key={m.id} className="cete_hero_member_card">
                        <button type="button" className="cete_hero_member_btn" title={m.description || t("点击在输入框 @{name}", { name: m.name })} onClick={() => insertMention(m.name)}>
                          {avatarFor(m, 20)}
                          <span>{m.name}</span>
                          {m.mode === 'agent' && <span className="cete_hero_member_role" title={t("Agent 模式 · 可调用工具")}><Icon name="terminal" size={11} /></span>}
                        </button>
                        <button type="button" className="cete_hero_dm_btn" title={t("私信 {name}", { name: m.name })} onClick={() => selectItem(m.id)}>
                          <Icon name="mail" size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : null}
                {showWelcome ? (
                  <TaskWelcome canRead={!!status?.permissionPresets?.includes('read-only')} sessions={sessions}
                    browse={() => setWizard('single')} begin={async (id, text, review, projectSession) => {
                    await refreshAll()
                    if (selectedIdRef.current !== selectedId || !selectItem(id)) return
                    if (projectSession) sessions.choose(id, projectSession)
                    const key = projectSession ?? sessions.start(id)
                    conversation.setTextForId(key, text)
                    if (review) arrangeFor(key, { mode: 'review', limit: 1 })
                    requestAnimationFrame(() => textareaRef.current?.focus())
                  }} />
                ) : selectedBot.canManageBots ? (
                  <div className="cete_butler_grid" aria-label={t("Cete 管家快捷能力")}>
                    {BUTLER_QUICK_PROMPTS.map(item => (
                      <button
                        key={item.id}
                        type="button"
                        className="cete_butler_card"
                        disabled={!fillExample}
                        onClick={() => fillExample?.(t(item.prompt))}
                      >
                        <span className="cete_butler_card_title">{t(item.title)}</span>
                        <div className="cete_butler_card_desc">{t(item.desc)}</div>
                      </button>
                    ))}
                  </div>
                ) : selectedBot.kind === 'room' ? (
                  roomMembers.length >= 2 ? <RoomExamples members={roomMembers} fill={fillExample} /> :
                    <button type="button" className="cete_btn" onClick={() => setEditorMode({ open: true, target: selectedBot })}>
                      <Icon name="plus" size={14} />{t("邀请成员一起协作")}
                    </button>
                ) : (
                  <div className="cete_suggest">
                    {SUGGESTIONS[selectedBot.mode === 'agent' ? 'agent' : 'chat'].map(s => (
                      <button key={s} type="button" className="cete_suggest_item" onClick={() => fillExample?.(s)} disabled={!fillExample}>
                        <Icon name="sparkle" size={13} />
                        <span>{s}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <MessageList key={sessions.key} archived={archived} clean={sessions.active?.contextMode === 'clean'} onMention={insertMention} expandedReplies={expandedReplies} compactionExpanded={compactionExpanded}
                waitingCalls={waitingCalls} waitingHere={waitingHere} onConfigure={window.ceteDesktop ? openSettings : undefined}
                setProjectDrawerOpen={setProjectDrawerOpen}
                setCompactionExpanded={setCompactionExpanded} selectedId={selectedId} bots={bots}
                selectedBot={selectedBot} skills={skills} botById={botById} selectItem={selectItem}
                setEditorMode={setEditorMode}
                onResolved={() => { void refreshPendingSuggestions(selectedId); void refreshStatusAndSkills() }}
                refreshAll={refreshAll} teammateLink={teammateLink}
                pendingSuggestions={pendingSuggestions} setSaveSkillTarget={setSaveSkillTarget}
                setSaveMemoryTarget={setSaveMemoryTarget} setLightboxUrl={setLightboxUrl}
                setMainView={setMainView} textareaRef={textareaRef} conversation={conversation} />
            )}
          </div>
        </div>
        ) : null}

        {!atBottom && (messages.length > 0 || drafts.length > 0) ? (
          <button type="button" className="cete_jump" onClick={scrollToBottom} title={t("回到底部")}>
            <Icon name="arrowDown" size={15} />
            {selectedBot && sessions.active && isSessionUnread(sessions.active) && <span>{t("有新消息")}</span>}
          </button>
        ) : null}

        {archived && sessions.active ? (
          <div className="cete_archived_notice">{t("已归档")}
            <button type="button" className="cete_btn" onClick={() => void sessions.save(sessions.active!, 'restore').catch(err => setBannerError(String(err)))}>{t("恢复会话")}</button>
          </div>
        ) : selectedBot && !sessions.unavailable ? (
          <div className="cete_composer_wrap">
            {memoryNotice && <div className="cete_saved_note" role="status">
              <Icon name="check" size={14} />{memoryNotice}
              <button type="button" className="cete_memory_link" onClick={() => {
                setMemoryNotice('')
                setMainView('memory')
              }}>{t("管理记忆")}</button>
            </div>}
            {hereApprovals.length > 0 && <ApprovalCard key={hereApprovals[0]!.id} item={hereApprovals[0]!} bot={botById.get(hereApprovals[0]!.botId)}
              more={hereApprovals.length - 1} decide={attention.decide}
              here={hereApprovals[0]!.targetId === selectedId &&
                (hereApprovals[0]!.sessionId ?? legacySessionId(selectedId)) === (sessionId ?? legacySessionId(selectedId))}
              onOpen={() => openAttention(hereApprovals[0]!.targetId, hereApprovals[0]!.sessionId)} />}
            {!sending && queuesBehindDm ? (
              <div className="cete_waiting" role="status">
                <MemberLabel template={t("{name} 正在执行团队任务，此处私信可独立并行回复。")}>
                  <BotInlineChip bot={selectedBot} compact onSelect={selectItem} />
                </MemberLabel>
              </div>
            ) : null}
            <BackgroundTasks
              key={sessions.key}
              state={conversationTasks}
              onError={setBannerError}
              onOpen={() => {
                taskView.current = { tab: 'tasks', filter: 'active', scroll: 0 }
                setMainView('tasks')
              }}
            />
            <DeliveryQueue conversation={conversation} />
            <fieldset className="cete_compose_scope" disabled={sessions.pending}>
            <MessageComposer sessions={sessions} key={sessions.key} modelStatus={status} needsCredential={needsCredential} onConfigure={openSettings} sessionId={sessionId} onComposingChange={sessions.onComposingChange}
              onBotSaved={updated => setBots(prev => prev.map(b => b.id === updated.id ? updated : b))}
              onMissingKey={() => setKeyPrompt(true)}
              onEditAccess={() => setEditorMode({ open: true, target: selectedBot, ...(!window.ceteDesktop && selectedBot.kind === 'bot' && selectedBot.mode === 'chat'
                ? { openModel: true } : { workspace: true }) })}
              onEditModel={() => setEditorMode({ open: true, openModel: true, target: selectedBot })} inlineStop={inlineStop} arrangement={arrangement} setArrangement={setArrangement} selectedName={selectedName} selectedId={selectedId}
              roomMembers={roomMembers} selectedBot={selectedBot} skills={skills}
              selectedSkillIds={selectedSkillIds} setSelectedSkillIds={setSelectedSkillIds}
              textareaRef={textareaRef} selectedIdRef={selectedIdRef} conversation={conversation} />
            </fieldset>
          </div>
        ) : null}
        </div>
        {selectedBot && isBotActivityTab && preview === 'closed' && (
          <ConversationPanel sessionId={sessions.active?.projectSource ?? sessionId} key={sessions.key} id={selectedBot.id} close={() => setBotTab('messages')}
            edit={() => setEditorMode({ open: true, target: selectedBot, workspace: true })}>
            <TeamActivity activityLoading={activityLoading} activityError={activityError}
                selectItem={(id: string, sid?: string) => { selectItem(id); sessions.choose(id, sid ?? legacySessionId(id)) }} teammateLink={teammateLink} loadTeamActivity={loadTeamActivity}
                activeTeamActivity={activeTeamActivity} bot={selectedBot} />
          </ConversationPanel>
        )}
        {selectedBot?.kind === 'room' && drawer ? (
          <ProjectDrawer sessionId={sessions.active?.projectSource ?? sessionId} bound={!!sessions.active?.project}
            key={sessions.key}
            focus={patrolTarget}
            onJump={task => {
              setProjectDrawerOpen(false)
              sessions.choose(selectedId, task.sessionId ?? legacySessionId(selectedId))
              startJump({ id: task.id, taskId: task.id, sessionId: task.sessionId, fromBotId: task.ownerId, conversationId: selectedId,
                createdAtMs: task.createdAtMs, kind: 'task_completed', fromResults: true })
            }}
            taskState={conversationTasks}
            workspaceHost={status?.workspaceHost}
            room={selectedBot}
            members={roomMembers}
            onSaved={updated => setBots(prev => prev.map(b => b.id === updated.id ? updated : b))}
            onEditRoom={() => setEditorMode({ open: true, target: selectedBot, workspace: true })}
            onEditMemory={() => setEditorMode({ open: true, target: selectedBot, memory: true })}
            onEditMemberPermissions={member => setEditorMode({ open: true, target: member, permissions: true })}
            onMention={name => insertMention(name)}
            onOpenBot={id => selectItem(id)}
            onClose={() => setProjectDrawerOpen(false)}
          />
        ) : null}
        </div>
        )}
      </section>
      </DeliveryPreview>

      {sessions.browser && <SessionBrowser sessions={sessions} titleFor={titleFor} bots={bots} targetId={selectedId} initialScope={sessions.browserScope} choose={openSession}
        onHistorySelect={(id, sourceSession) => {
          if (!selectItem(id)) return
          sessions.choose(id, sourceSession ?? legacySessionId(id))
          setHistoryRefresh(value => value + 1)
        }} />}
      {handoff && <SessionHandoff key={sessions.key} sessions={sessions} bots={bots} targetId={selectedId} messages={messages} close={() => setHandoff(false)} start={startSession} />}

      {saveMemoryTarget && selectedBot ? (
        <SaveMemoryModal sourceSessionId={sessionId}
          initialContent={saveMemoryTarget.text}
          conversation={selectedBot}
          sourceMessageId={saveMemoryTarget.messageId}
          bots={bots}
          onClose={() => setSaveMemoryTarget(null)}
          onSaved={name => {
            setMemoryNotice(t("已保存到「{name}」", { name }))
            setMemoryRevision(n => n + 1)
            void refreshStatusAndSkills()
          }}
        />
      ) : null}
      {saveSkillTarget && selectedBot ? (
        <SaveSkillModal sessionId={sessionId}
          conversation={selectedBot}
          messageId={saveSkillTarget.messageId}
          fallbackText={saveSkillTarget.text}
          onClose={() => setSaveSkillTarget(null)}
          onSaved={() => void refreshAll(selectedId)}
        />
      ) : null}

      {workspaceTool ? (
        <WorkspaceTools
          key={workspaceTool}
          tool={workspaceTool}
          current={selectedBot}
          hostReady={Boolean(status?.hasAgents && status?.hasLlm)}
          showSubagents={mainView === 'guide'}
          onFillExample={fillExample && (mainView === 'guide' || mainView === 'chat') ? text => {
            setWorkspaceTool(null)
            setBotTab('messages')
            if (narrow) setSidebarOpen(false)
            fillExample(text)
          } : undefined}
          bots={bots}
          skills={skills}
          onClose={() => setWorkspaceTool(null)}
          onEditBot={bot => { setWorkspaceTool(null); setEditorMode({ open: true, target: bot }) }}
          onSelect={(id: string, sourceSession?: string) => { setWorkspaceTool(null); selectItem(id); sessions.choose(id, sourceSession ?? legacySessionId(id)); setHistoryRefresh(value => value + 1) }}
        />
      ) : null}

      {wizard && <ButlerWizard initialMode={wizard} bots={bots} onClose={() => setWizard(null)} onCreated={async id => {
        setWizard(null)
        await refreshAll(id)
        selectItem(id)
      }} />}
      {editorMode.open ? (
        <BotEditorModal
          workspaceHost={status?.workspaceHost}
          openModel={editorMode.openModel} openPermissions={editorMode.permissions} openWorkspace={editorMode.workspace}
          openMemory={editorMode.memory}
          onMemoryResolved={() => {
            setMemoryRevision(n => n + 1)
            void refreshPendingSuggestions(selectedIdRef.current)
            void refreshStatusAndSkills()
          }}
          permissionPresets={status?.permissionPresets}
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
          className="cete_settings_backdrop"
          onClick={(e) => { if (e.target === e.currentTarget) { setInitialSettingsTool(null); closeSettings() } }}
        >
          <div
            className="cete_modal cete_settings_modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cete-settings-title"
          >
            <ConfigPage
              key={initialSettingsTool ?? 'default'}
              view="page"
              form={configForm}
              initialInlineTool={initialSettingsTool}
              onClose={() => { setInitialSettingsTool(null); closeSettings() }}
              onOpenTool={tool => {
                if (tool === 'skills') {
                  if (!closeSettings()) return
                  setInitialSettingsTool(null)
                  setMainView('skills')
                  return
                }
                setInitialSettingsTool(tool)
              }}
              renderInlineTool={(tool, back) => {
                if (tool === 'usage') return <UsageCenter bots={bots} onClose={back} />
                if (tool === 'schedule') return <ScheduleEditor bots={bots} skills={skills} onSelect={(id, sid) => {
                  if (!closeSettings()) return
                  setInitialSettingsTool(null)
                  selectItem(id)
                  sessions.choose(id, sid ?? legacySessionId(id))
                  setHistoryRefresh(value => value + 1)
                }} />
                if (tool === 'host') return <HostTools
                  key={selectedBot?.id}
                  current={selectedBot}
                  hostReady={Boolean(status?.hasAgents && status?.hasLlm)}
                  showSubagents={false}
                  onFillExample={fillExample ? text => {
                    if (!closeSettings()) return
                    setInitialSettingsTool(null)
                    setBotTab('messages')
                    fillExample(text)
                  } : undefined}
                  onEditBot={bot => {
                    if (!closeSettings()) return
                    setInitialSettingsTool(null)
                    setEditorMode({ open: true, target: bot })
                  }}
                />
                return <Guide bot={selectedBot} members={roomMembers} fill={fillExample ? (text, mode) => {
                  if (!closeSettings()) return
                  setInitialSettingsTool(null)
                  fillExample(text, mode)
                } : undefined}
                  room={bots.find(bot => bot.kind === 'room' && bot.memberIds.length >= 2)}
                  selectRoom={id => { if (closeSettings()) { setInitialSettingsTool(null); selectItem(id) } }}
                  actions={{
                    chat: () => { setInitialSettingsTool(null); closeSettings() },
                    team: () => { if (closeSettings()) { setInitialSettingsTool(null); setWizard('team') } },
                    workspace: () => { if (closeSettings()) { setInitialSettingsTool(null); setEditorMode({ open: true, target: selectedBot, workspace: true }) } },
                    tasks: () => { if (closeSettings()) { setInitialSettingsTool(null); setMainView('tasks') } },
                    memory: () => { if (closeSettings()) { setInitialSettingsTool(null); setMainView('memory') } },
                    skills: () => { if (closeSettings()) { setInitialSettingsTool(null); setMainView('skills') } },
                    schedule: () => setInitialSettingsTool('schedule'),
                    host: () => setInitialSettingsTool('host'),
                  }} />
              }}
              focusMemory={memorySettings}
              closeGuard={settingsCloseGuard}
              closeBtnRef={settingsCloseBtnRef}
            />
          </div>
        </div>
      ) : null}

      <TooltipLayer containerRef={shell} />

      {keyPrompt && needsCredential && (
        <ConfirmDialog danger={false}
          title={t("发送前需要 API 密钥")}
          message={t("当前服务商还没有密钥。草稿会保留，设置完成后请再次发送。")}
          confirmLabel={t("去设置")}
          onConfirm={() => { setKeyPrompt(false); openSettings() }}
          onCancel={() => { setKeyPrompt(false); textareaRef.current?.focus() }}
        />
      )}

      {clearConfirmBot ? (
        <ConfirmDialog
          title={t("清空对话记录")}
          message={t("确定要清空「{name}」的全部对话记录吗？此操作无法撤销。", { name: displayBotName(clearConfirmBot.id, clearConfirmBot.name) })}
          confirmLabel={t("确认清空")}
          busy={clearingMessages}
          onConfirm={() => void confirmClearMessages()}
          onCancel={() => setClearConfirmBot(null)}
        />
      ) : null}

      {lightboxUrl ? (
        <div className="cete_backdrop" onClick={() => setLightboxUrl(null)}>
          <img src={lightboxUrl} alt="preview" className="cete_lightbox_img" />
        </div>
      ) : null}
    </div>
    </BotMentionProvider>
  )
}
