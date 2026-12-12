import { displayBotName, displayTaskMessage, getLocale, localize, t, useLocaleRefresh } from './i18n.ts'
import { lastBlockedOperation, permissionAdvice } from '../shared/permissionIssues.ts'
import { WorkspaceNav, type MainView } from './WorkspaceNav.tsx'
import { useRunStream, type StreamingDraft } from './useRunStream.ts'
import { WorkspaceTools, type WorkspaceTool } from './WorkspaceTools.tsx'
import { MemoryCenter } from './memory/MemoryCenter.tsx'
import { MemorySuggestionList } from './memory/MemorySuggestion.tsx'
import { SaveMemoryModal } from './memory/SaveMemoryModal.tsx'
import { SkillCenter } from './skills/SkillCenter.tsx'
import { SaveSkillModal } from './skills/SaveSkillModal.tsx'
import { BUTLER_DESCRIPTION, BUTLER_NAME, BUTLER_QUICK_PROMPTS, BUTLER_SYSTEM_PROMPT } from '../shared/butler.ts'
import { RelayRibbon } from './RelayRibbon.tsx'
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type {
  ToolStep,
  DispatchMode,
  BotTeamActivityItem,
  CeteStatusSnapshot,
  MemoryRecord,
  MessageRecord,
  PublicBotRecord,
  RoomMode,
  SkillRecord,
} from '../shared/types.ts'
import { ceteApi, type BotSavePayload } from './api.ts'
import { BotAvatar, CeteLogo, type AvatarState } from './avatars.tsx'
import { BotEditorModal } from './BotEditorModal.tsx'
import { ContextTraceBar, DivingIndicator, formatDuration, MessageActions, ThinkingBlock, ToolSteps } from './chatParts.tsx'
import { ConfigPage, type ConfigPageForm } from './ConfigPage.tsx'
import { ConfirmDialog } from './ConfirmDialog.tsx'
import { Icon } from './icons.tsx'
import { BotInlineChip, BotMentionProvider, SafeMarkdown } from './markdown.tsx'
import { ConsultationCard, useConsultations } from './ConsultationCard.tsx'
import { BackgroundTasks } from './BackgroundTasks.tsx'
import { TasksInboxPanel } from './TasksInboxPanel.tsx'
import { ProjectDrawer } from './ProjectDrawer.tsx'
import { ensureCeteStyles } from './styles.ts'
const SUGGESTIONS: Record<'chat' | 'agent' | 'room', string[]> = localize({
  chat: ['帮我评审这段设计的边界条件', '用三句话解释 CAP 定理', '把下面这段话改得更简洁'],
  agent: ['看看当前目录有哪些文件', '帮我找出项目里所有 TODO', '检查 package.json 里的依赖版本'],
  room: ['大家围绕「单体 vs 微服务」互相讨论并收敛结论', '请 @Moby 先评审方案，再 @Lumi 总结要点', '给这个新功能起 5 个名字并互相挑刺'],
})

const ROOM_MODE_META: Record<RoomMode, { label: string; short: string; desc: string; icon: 'relay' | 'repeat' | 'users' | 'sparkle' }> = localize({
  relay: { label: '智能协作', short: '智能协作', desc: '自动选择合适的成员，可私信求助或交接', icon: 'relay' },
  coordinator: { label: '总管统筹', short: '总管', desc: '首位成员派工，成员各答一轮后由总管汇总', icon: 'sparkle' },
  roundtable: { label: '多轮圆桌', short: '圆桌', desc: '成员轮流讨论，没有补充就跳过', icon: 'repeat' },
  once: { label: '单轮发言', short: '单轮', desc: '每人依次回答一次', icon: 'users' },
})

const DISPATCH_OPTIONS = localize([
  { mode: 'parallel', icon: 'layers', label: '后台并行', hint: '@ 多位成员，同时开工' },
  { mode: 'sequence', icon: 'arrowRight', label: '后台接力', hint: '开头依次 @ 成员，前一位成功后交接' },
  { mode: 'coordinator', icon: 'sparkle', label: '本次由总管带队', hint: '首位群成员分工并在群里汇总' },
] as const)

function formatTime(ts: number): string {
  if (!ts) return ''
  try {
    const d = new Date(ts)
    const english = getLocale() === 'en'
    const hm = d.toLocaleTimeString(english ? 'en-GB' : 'zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
    if (d.toDateString() === new Date().toDateString()) return hm
    return english ? `${d.getMonth() + 1}/${d.getDate()} ${hm}` : `${d.getMonth() + 1}月${d.getDate()}日 ${hm}`
  } catch {
    return ''
  }
}

function relativeTime(ts?: number): string {
  if (!ts) return ''
  const diff = Date.now() - ts
  if (diff < 60_000) return t("刚刚")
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
  return bot.kind === 'room' ? t("群聊") : bot.mode === 'agent' ? t("Agent · 执行") : t("Chat · 对话")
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

export interface WorkbenchPanelProps {
  configForm?: ConfigPageForm
}

export function WorkbenchPanel({ configForm }: WorkbenchPanelProps = {}) {
  useLocaleRefresh()
  ensureCeteStyles()

  const [status, setStatus] = useState<CeteStatusSnapshot | null>(null)
  const [bots, setBots] = useState<PublicBotRecord[]>([])
  const [skills, setSkills] = useState<SkillRecord[]>([])
  const [loaded, setLoaded] = useState(false)
  const [selectedId, setSelectedId] = useState<string>('')
  const [mainView, setMainView] = useState<MainView>('chat')
  const [workspaceTool, setWorkspaceTool] = useState<WorkspaceTool | null>(null)
  const [selectedSkillIds, setSelectedSkillIds] = useState<string[]>([])
  const [saveMemoryTarget, setSaveMemoryTarget] = useState<{ messageId?: string; text: string } | null>(null)
  const [saveSkillTarget, setSaveSkillTarget] = useState<{ messageId?: string; text: string } | null>(null)
  const [pendingSuggestions, setPendingSuggestions] = useState<MemoryRecord[]>([])
  const [search, setSearch] = useState('')
  const [sidebarOpen, setSidebarOpen] = useState(() => !isNarrowViewport())
  const narrow = useNarrowViewport()
  useEffect(() => { setSidebarOpen(!narrow) }, [narrow])
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const [, forceSeen] = useState(0)

  const [dragging, setDragging] = useState(false)
  const [mentionIdx, setMentionIdx] = useState(0)

  const [globalError, setGlobalError] = useState('')
  const [projectDrawerOpen, setProjectDrawerOpen] = useState(false)
  const [modeMenuOpen, setModeMenuOpen] = useState(false)

  const [editorMode, setEditorMode] = useState<{ open: boolean; permissions?: boolean; target?: PublicBotRecord | null; defaultKind?: 'bot' | 'room' }>({ open: false })
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [clearConfirmBot, setClearConfirmBot] = useState<PublicBotRecord | null>(null)
  const [clearingMessages, setClearingMessages] = useState(false)
  const [editingMsg, setEditingMsg] = useState<{ id: string; text: string; explicitSkillIds?: string[] } | null>(null)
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
    setAtBottom(true)
    setBotTab('messages')
    setMainView('chat')
    setSelectedId(id)
    setSelectedSkillIds([])
    if (narrow) setSidebarOpen(false)
  }, [narrow, setAtBottom])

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
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const settingsTriggerRef = useRef<HTMLButtonElement | null>(null)
  const settingsCloseBtnRef = useRef<HTMLButtonElement | null>(null)

  selectedIdRef.current = selectedId
  botTabRef.current = botTab
  const selectedBot = bots.find(b => b.id === selectedId) ?? null
  const selectedName = displayBotName(selectedBot?.id, selectedBot?.name ?? '')
  const selectedDescription = selectedBot?.description === BUTLER_DESCRIPTION ? t(BUTLER_DESCRIPTION) : selectedBot?.description
  const botById = useMemo(() => new Map(bots.map(b => [b.id, b])), [bots])

  const extractPollTimerRef = useRef<number | null>(null)
  const refreshPendingSuggestions = useCallback(async (convId: string, pollAttempt = 0) => {
    if (extractPollTimerRef.current !== null) {
      window.clearTimeout(extractPollTimerRef.current)
      extractPollTimerRef.current = null
    }
    if (!convId) {
      setPendingSuggestions([])
      return
    }
    try {
      const res = await ceteApi.listMemories({ status: 'pending', sourceConversationId: convId, limit: 5 })
      if (selectedIdRef.current !== convId) return
      setPendingSuggestions(res.memories)
      // Keep polling while background extraction is actively running (up to 48s, matching 45s backend timeout)
      if (res.extracting && pollAttempt < 32) {
        extractPollTimerRef.current = window.setTimeout(() => {
          void refreshPendingSuggestions(convId, pollAttempt + 1)
        }, 1500)
      }
    } catch {}
  }, [])

  useEffect(() => {
    if (mainView === 'chat') {
      void refreshPendingSuggestions(selectedId)
    }
    return () => {
      if (extractPollTimerRef.current !== null) {
        window.clearTimeout(extractPollTimerRef.current)
        extractPollTimerRef.current = null
      }
    }
  }, [selectedId, mainView, refreshPendingSuggestions])

  const { messages, compaction, setCompaction, historyReady, historyError, hasEarlier, loadingEarlier, scrollAnchor,
    loadMessages, resetHistory, setHistoryRefresh, composerText, setComposerText, pendingAtts,
    setPendingAtts, uploading, uploadFiles, sending, run, runs, relayQueue, draft, bannerError,
    setBannerError, queuedMessages, removeQueuedMessage, updateQueuedMessage, sendQueuedNow,
    handleSend, handleResumeFromMessage, handleStop } = useRunStream(selectedId, selectedBot, scrollRef,
    setAtBottom, true, async target => {
      await refreshAll()
      void refreshPendingSuggestions(target.id, 0)
      if (target.kind === 'room' && botTabRef.current === 'activity' && selectedIdRef.current !== target.id) {
        await loadTeamActivity(selectedIdRef.current)
      }
    })
  const [editingQueue, setEditingQueue] = useState<{ id: string; text: string } | null>(null)
  const [compacting, setCompacting] = useState(false)
  const [compactionExpanded, setCompactionExpanded] = useState(false)
  const updateInboxCounts = useCallback((unread: number, active: number) => {
    setStatus(prev => prev && (prev.unreadInboxCount !== unread || prev.activeTasksCount !== active)
      ? { ...prev, unreadInboxCount: unread, activeTasksCount: active } : prev)
  }, [])
  const [toolsOpen, setToolsOpen] = useState(false)
  const [dispatchMode, setDispatchMode] = useState<DispatchMode>('chat')
  useEffect(() => {
    setToolsOpen(false)
    setCompactionExpanded(false)
    setDispatchMode('chat')
  }, [selectedId])
  useEffect(() => {
    if (editingQueue && !queuedMessages.some(item => item.id === editingQueue.id)) {
      setEditingQueue(null)
    }
  }, [editingQueue, queuedMessages])

  const refreshAll = useCallback(async (keepSelection?: string) => {
    try {
      const [st, list, skillList] = await Promise.all([
        ceteApi.getStatus(),
        ceteApi.listBots(),
        ceteApi.listSkills().catch(() => [] as SkillRecord[]),
      ])
      setStatus(st)
      setBots(list)
      setSkills(skillList)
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

  const [openingAssistant, setOpeningAssistant] = useState(false)
  const assistant = bots.find(bot => bot.kind === 'bot' && (bot.id === 'bot-assistant' || bot.canManageBots))
  const openAssistantChat = async () => {
    if (!loaded || openingAssistant) return
    setMainView('chat')
    setWorkspaceTool(null)
    setBotTab('messages')
    if (assistant) {
      selectItem(assistant.id)
      requestAnimationFrame(() => textareaRef.current?.focus())
      return
    }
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

  const closeSettings = useCallback(() => {
    setSettingsOpen(false)
    void refreshStatusAndSkills()
    requestAnimationFrame(() => {
      settingsTriggerRef.current?.focus()
    })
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

  useLayoutEffect(() => () => {
    if (followFrame.current !== null) {
      cancelAnimationFrame(followFrame.current)
      followFrame.current = null
    }
  }, [selectedId, botTab])

  // Follow arriving content until the reader moves up. Restore the anchor when prepending history.
  useLayoutEffect(() => {
    const el = scrollRef.current
    const anchor = scrollAnchor.current
    scrollAnchor.current = null
    if (!el) return
    if (anchor?.id === selectedId && el.contains(anchor.element)) {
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
  }, [selectedId, messages.length, draft?.text, draft?.reasoning, draft?.steps, atBottom, botTab])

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
        setProjectDrawerOpen(false)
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

  const handleSaveBot = async (payload: BotSavePayload) => {
    const saved = await ceteApi.saveBot(payload)
    await refreshAll(editorMode.permissions ? undefined : saved.id)
  }

  const handleDeleteBot = async (id: string, deleteWorkspace = false) => {
    await ceteApi.deleteBot(id, deleteWorkspace)
    await refreshAll('')
  }

  const handleClearMessages = () => {
    if (!selectedBot || sending || loadingEarlier) return
    setClearConfirmBot(selectedBot)
  }

  const confirmClearMessages = async () => {
    if (!clearConfirmBot || sending || loadingEarlier) return
    setClearingMessages(true)
    try {
      await ceteApi.clearMessages(clearConfirmBot.id)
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
  const q = search.trim().toLowerCase()
  const matches = (b: PublicBotRecord) => !q || b.name.toLowerCase().includes(q) || b.description.toLowerCase().includes(q)
  const soloBots = bots.filter(b => b.kind === 'bot' && matches(b))
  const rooms = bots.filter(b => b.kind === 'room' && matches(b))

  const roomMembers = selectedBot?.kind === 'room'
    ? selectedBot.memberIds.map(id => botById.get(id)).filter((b): b is PublicBotRecord => Boolean(b))
    : []

  const modelBadgeText = selectedBot
    ? selectedBot.kind === 'room'
      ? t("{count} 名成员", { count: roomMembers.length })
      : selectedBot.modelConfig.source === 'custom'
        ? `Custom · ${selectedBot.modelConfig.model || '未配置'}`
        : selectedBot.modelConfig.provider && selectedBot.modelConfig.model
          ? selectedBot.modelConfig.model
          : status?.defaultSelection
            ? t("默认 · {model}", { model: status.defaultSelection.model })
            : t("DSH 默认模型")
    : ''

  // @mention autocomplete (rooms only) & /skill autocomplete (any conversation)
  const mentionMatch = selectedBot?.kind === 'room' ? /(^|\s)@([^\s@]*)$/.exec(composerText) : null
  const mentionOptions = mentionMatch
    ? roomMembers.filter(m => m.name.toLowerCase().startsWith((mentionMatch[2] ?? '').toLowerCase()))
    : []
  const applyMention = (name: string) => {
    setComposerText(prev => prev.replace(/(^|\s)@([^\s@]*)$/, `$1@${name} `))
    setMentionIdx(0)
    textareaRef.current?.focus()
  }

  const slashMatch = !mentionOptions.length ? /(?:^|\s)\/([^\s]*)$/.exec(composerText) : null
  const slashOptions = slashMatch
    ? skills.filter(s =>
        !selectedSkillIds.includes(s.id)
        && (s.name.toLowerCase().includes((slashMatch[1] ?? '').toLowerCase())
          || (s.tags ?? []).some(t => t.toLowerCase().includes((slashMatch[1] ?? '').toLowerCase()))),
      )
    : []
  const applySlashSkill = (skill: SkillRecord) => {
    setSelectedSkillIds(prev => prev.includes(skill.id) ? prev : [...prev, skill.id])
    setComposerText(prev => prev.replace(/(?:^|\s)\/([^\s]*)$/, '').trimStart())
    setMentionIdx(0)
    textareaRef.current?.focus()
  }
  const dispatchOption = DISPATCH_OPTIONS.find(option => option.mode === dispatchMode)
  const insertShortcut = (shortcut: string) => {
    setComposerText(text => text.trimEnd() ? text.trimEnd() + ' ' + shortcut : shortcut)
    setMentionIdx(0)
    textareaRef.current?.focus()
  }
  const sendComposer = async () => {
    const skillsToSend = selectedSkillIds.length > 0 ? [...selectedSkillIds] : undefined
    if (await handleSend(undefined, skillsToSend, dispatchMode)) {
      if (selectedIdRef.current !== selectedId) return
      if (skillsToSend) setSelectedSkillIds([])
      setDispatchMode('chat')
    }
  }

  const botStateFor = (id: string): { state: AvatarState; label?: string } => {
    for (const current of runs.values()) {
      const sender = current?.consultations?.get(id)
      if (sender) return { state: 'working', label: `正在处理 ${sender} 的私信…` }
    }
    const live = [...runs.values()].find(other => other?.speakerId === id && !other.waiting)
      ?? runs.get(id) ?? [...runs.values()].find(other => other?.speakerId === id)
    if (live) return { state: live.waiting ? 'waiting' : live.phase, label: live.label }
    return { state: 'idle' }
  }

  const avatarFor = (b: PublicBotRecord, size: number, state: AvatarState = 'idle', animate = false) => (
    <BotAvatar preset={b.avatarPreset} seed={b.id} color={b.avatarColor} letter={b.avatarEmoji} size={size} state={state} animate={animate} reactive />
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
        data-live={live.label !== undefined}
        onClick={() => selectItem(bot.id)}
        onKeyDown={(e) => { if (e.key === 'Enter') selectItem(bot.id) }}
      >
        {avatarFor(bot, 30, live.state, true)}
        <div className="cete_item_meta">
          <div className="cete_item_name">
            <span>{displayBotName(bot.id, bot.name)}</span>
            {bot.mode === 'agent' && bot.kind === 'bot' ? <span className="cete_agent_mark" title={t("Agent 模式 · 可调用工具")}><Icon name="terminal" size={12} strokeWidth={1.9} /></span> : null}
          </div>
          <div className="cete_item_sub" data-live={live.label !== undefined}>
            {live.label ?? (displayTaskMessage(bot.lastMessagePreview ?? '') || (bot.description === BUTLER_DESCRIPTION ? t(BUTLER_DESCRIPTION) : bot.description) || t("暂无对话"))}
          </div>
        </div>
        <div className="cete_item_tail">
          {unread ? <span className="cete_unread" /> : <span className="cete_item_time">{relativeTime(bot.lastMessageAtMs)}</span>}
          <button
            type="button"
            className="cete_icon_btn cete_item_edit"
            title={t("编辑")}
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
          title={kind === 'room' ? t("新建群聊") : t("新建智能体")}
          onClick={() => setEditorMode({ open: true, target: null, defaultKind: kind })}
        >
          <Icon name="plus" size={14} />
        </button>
      </div>
      {!collapsed[key] ? (
        <div className="cete_section_list">
          {items.length === 0 ? <div className="cete_section_empty">{q ? t("没有匹配项") : t("还没有条目")}</div> : items.map(renderRosterItem)}
        </div>
      ) : null}
    </div>
  )

  const handleDeleteMessage = async (messageId: string) => {
    if (!selectedBot || sending) return
    try {
      await ceteApi.deleteMessage(selectedBot.id, messageId, false)
      resetHistory()
      await loadMessages(selectedBot.id)
      await refreshAll(selectedBot.id)
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : String(err))
    }
  }

  const handleRegenerateMessage = async (botMsg: MessageRecord) => {
    if (!selectedBot || sending) return
    // In a team room, retrying an aborted/failed reply resumes from that speaker without wiping earlier teammates
    if (selectedBot.kind === 'room' && (botMsg.status === 'aborted' || botMsg.status === 'error')) {
      await handleResumeFromMessage(botMsg.id)
      return
    }
    const idx = messages.findIndex(m => m.id === botMsg.id)
    if (idx < 0) return
    // Find the preceding user message to replay
    let userIdx = -1
    for (let i = idx - 1; i >= 0; i -= 1) {
      if (messages[i]!.role === 'user') {
        userIdx = i
        break
      }
    }
    if (userIdx < 0) return
    const userMsg = messages[userIdx]!
    try {
      await ceteApi.deleteMessage(selectedBot.id, userMsg.id, true)
      resetHistory()
      await loadMessages(selectedBot.id)
      await handleSend(userMsg.text, userMsg.explicitSkillIds)
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : String(err))
    }
  }

  const handleEditResend = async () => {
    if (!selectedBot || !editingMsg || sending) return
    const nextText = editingMsg.text.trim()
    if (!nextText) return
    const targetId = editingMsg.id
    const nextSkills = editingMsg.explicitSkillIds && editingMsg.explicitSkillIds.length > 0
      ? editingMsg.explicitSkillIds
      : undefined
    setEditingMsg(null)
    try {
      await ceteApi.deleteMessage(selectedBot.id, targetId, true)
      resetHistory()
      await loadMessages(selectedBot.id)
      await handleSend(nextText, nextSkills)
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : String(err))
    }
  }

  const renderPermissionNotice = (sender: PublicBotRecord | null | undefined, steps: ToolStep[] = [], error?: string) => {
    const blocked = lastBlockedOperation(steps)
    const issue = blocked?.issue
    const target = blocked?.teammateId === undefined ? sender : botById.get(blocked.teammateId)
    const presetFailed = error?.includes('智能体的执行权限')
    if (!issue && !presetFailed) return null
    return (
      <div className="cete_permission_notice" role="status">
        <span>
          <strong>{blocked ? t("{tool} 操作受限", { tool: blocked.tool }) : t("权限设置未生效")}</strong>
          {issue ? t(permissionAdvice[issue]) : t("请检查 DSH 插件或重新选择执行权限。")}
        </span>
        {target?.kind === 'bot' && target.mode === 'agent' && target.modelConfig?.source !== 'custom' ? (
          <button type="button" className="cete_btn" onClick={() => setEditorMode({ open: true, target, permissions: true })}>
            {blocked?.teammateId ? t("检查 {name} 的权限", { name: target.name }) : t("检查执行权限")}
          </button>
        ) : null}
        {selectedBot?.kind === 'room' && blocked?.teammateId === undefined && (issue === 'workspace' || issue === 'sandbox') ? (
          <button type="button" className="cete_btn" onClick={() => setProjectDrawerOpen(true)}>{t("群工作目录")}</button>
        ) : null}
      </div>
    )
  }

  const renderBotMessage = (msg: MessageRecord) => {
    const sender = (msg.senderId && botById.get(msg.senderId)) || selectedBot
    const senderName = displayBotName(msg.senderId ?? sender?.id, msg.senderName || sender?.name || 'Bot')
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
              <span>{t("接力")} {teammateLink(msg.replyToBotName, msg.replyToBotId)}</span>
            </span>
          ) : null}
          <span className="cete_turn_time">{formatTime(msg.timestampMs)}</span>
        </div>
        <div className="cete_turn_body">
          {msg.reasoning ? <ThinkingBlock text={msg.reasoning} live={false} thinkingMs={msg.thinkingMs} /> : null}
          {msg.steps && msg.steps.length > 0 ? <ToolSteps steps={msg.steps} live={false} /> : null}
          {renderPermissionNotice(sender, msg.steps, msg.error)}
          {msg.text ? <SafeMarkdown text={displayTaskMessage(msg.text)} /> : null}
          {failed ? (
            <div className="cete_err_line">
              <Icon name="x" size={14} strokeWidth={2.2} />
              <span>
                {msg.abortedReason === 'timeout' || msg.error?.includes("超时")
                  ? (msg.error || t("单轮思考/执行超时，可在群组设置中调高单轮超时时间。"))
                  : msg.status === 'aborted'
                    ? t("已中止")
                    : msg.error || t("执行失败")}
              </span>
              <span className="cete_err_actions">
                <button
                  type="button"
                  className="cete_err_action_btn"
                  disabled={sending}
                  onClick={() => void handleResumeFromMessage(msg.id)}
                >
                  <Icon name="refresh" size={11} />
                  <span>{selectedBot?.kind === 'room' ? t("从此处继续") : t("重试")}</span>
                </button>
                {(msg.abortedReason === 'timeout' || msg.error?.includes("超时")) && selectedBot ? (
                  <button
                    type="button"
                    className="cete_err_action_btn"
                    onClick={() => setEditorMode({ open: true, target: selectedBot })}
                  >
                    <Icon name="clock" size={11} />
                    <span>{t("调高超时")}</span>
                  </button>
                ) : null}
              </span>
            </div>
          ) : null}
          {!failed && msg.mentionedBotNames && msg.mentionedBotNames.length > 0 ? (
            <div className="cete_mentions_bar">
              <span className="cete_mentions_label"><Icon name="relay" size={11} /> {t("传递给")}</span>
              {msg.mentionedBotNames.map((name) => {
                const target = bots.find(b => b.kind === 'bot' && b.name.toLowerCase() === name.toLowerCase())
                if (target) {
                  return <BotInlineChip key={name} bot={target} onSelect={selectItem} compact />
                }
                return (
                  <span key={name} className="cete_mention_pill">
                    @{name}
                  </span>
                )
              })}
            </div>
          ) : null}
        </div>
        {msg.contextTrace ? (
          <ContextTraceBar
            trace={msg.contextTrace}
            onOpenMemoryCenter={() => setMainView('memory')}
            onOpenSkillCenter={() => setMainView('skills')}
          />
        ) : null}
        <MessageActions
          messageId={msg.id}
          text={msg.text}
          meta={meta}
          disabled={sending}
          onRegenerate={() => void handleRegenerateMessage(msg)}
          onSaveMemory={() => setSaveMemoryTarget({ messageId: msg.id, text: msg.text })}
          onSaveSkill={() => setSaveSkillTarget({ messageId: msg.id, text: msg.text })}
          onDelete={() => void handleDeleteMessage(msg.id)}
        />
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
              <span className="cete_dm_in_from">{t("来自同事")} <strong>{msg.dmFromBotName}</strong> {t("的私信")}</span>
              <span className="cete_turn_time">{formatTime(msg.timestampMs)}</span>
              {fromBot ? (
                <button
                  type="button"
                  className="cete_dm_jump"
                  onClick={() => selectItem(fromBot.id)}
                  title={`切换到 ${fromBot.name} 的对话`}
                >
                  {t("查看对话")} <Icon name="arrowRight" size={11} />
                </button>
              ) : null}
            </div>
            {msg.text ? <div className="cete_dm_in_text">{msg.text}</div> : null}
          </div>
        </div>
      )
    }
    const isEditing = editingMsg?.id === msg.id
    return (
      <div key={msg.id} data-cete-message="" className="cete_turn" data-role="user">
        <div className="cete_user_bubble">
          {isEditing ? (
            <div className="cete_edit_inline">
              {editingMsg.explicitSkillIds && editingMsg.explicitSkillIds.length > 0 ? (
                <div className="cete_att_list" style={{ marginBottom: 6 }}>
                  {editingMsg.explicitSkillIds.map(sid => {
                    const sk = skills.find(s => s.id === sid)
                    return (
                      <span key={sid} className="cete_skill_tag">
                        <Icon name="sparkle" size={12} />
                        <span>{sk?.name ?? sid}</span>
                        <button
                          type="button"
                          className="cete_icon_btn cete_icon_btn_xs"
                          onClick={() => setEditingMsg(prev => prev ? {
                            ...prev,
                            explicitSkillIds: (prev.explicitSkillIds ?? []).filter(x => x !== sid),
                          } : null)}
                        >
                          <Icon name="close" size={11} />
                        </button>
                      </span>
                    )
                  })}
                </div>
              ) : null}
              <textarea
                className="cete_textarea"
                value={editingMsg.text}
                onChange={e => setEditingMsg({ ...editingMsg, text: e.target.value })}
                onKeyDown={e => {
                  if (e.key === 'Escape') setEditingMsg(null)
                  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                    e.preventDefault()
                    void handleEditResend()
                  }
                }}
                autoFocus
              />
              <div className="cete_edit_inline_acts">
                <button type="button" className="cete_btn" onClick={() => setEditingMsg(null)}>{t("取消")}</button>
                <button type="button" className="cete_btn cete_btn_primary" disabled={!editingMsg.text.trim() || sending} onClick={() => void handleEditResend()}>{t("保存并重发")}</button>
              </div>
            </div>
          ) : (
            <>
              {msg.explicitSkillIds && msg.explicitSkillIds.length > 0 ? (
                <div className="cete_att_list" style={{ marginBottom: 4 }}>
                  {msg.explicitSkillIds.map(sid => {
                    const sk = skills.find(s => s.id === sid)
                    return (
                      <span key={sid} className="cete_skill_tag">
                        <Icon name="sparkle" size={11} />
                        <span>{sk?.name ?? sid}</span>
                      </span>
                    )
                  })}
                </div>
              ) : null}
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
            </>
          )}
        </div>
        {!isEditing ? (
          <div className="cete_user_actions">
            {msg.text ? (
              <button
                type="button"
                className="cete_icon_btn"
                title={t("编辑并重发")}
                aria-label={t("编辑并重发")}
                disabled={sending}
                onClick={() => setEditingMsg({ id: msg.id, text: msg.text, explicitSkillIds: msg.explicitSkillIds })}
              >
                <Icon name="edit" size={13} />
              </button>
            ) : null}
            <button
              type="button"
              className="cete_icon_btn"
              title={t("删除消息")}
              aria-label={t("删除消息")}
              disabled={sending}
              onClick={() => void handleDeleteMessage(msg.id)}
            >
              <Icon name="trash" size={13} />
            </button>
          </div>
        ) : null}
      </div>
    )
  }

  const renderDraft = (d: StreamingDraft) => {
    const speaker = botById.get(d.botId)
    const phase: AvatarState = run?.speakerId === d.botId
      ? run.waiting ? 'waiting' : run.phase
      : d.text ? 'working' : 'thinking'
    return (
      <div className="cete_turn" data-role="bot" data-live="true" data-relay={Boolean(d.replyToBotName)}>
        <div className="cete_turn_head">
          <BotAvatar preset={d.botAvatar ?? speaker?.avatarPreset} seed={d.botId} color={d.botColor} letter={d.botName.slice(0, 1)} size={22} state={phase} animate />
          <span className="cete_turn_name">{displayBotName(d.botId, d.botName)}</span>
          {d.mode === 'agent' ? <span className="cete_chip" data-tone="agent">Agent</span> : null}
          {d.replyToBotName ? (
            <span className="cete_handoff_pill">
              <Icon name="cornerDownRight" size={11} strokeWidth={2} />
              <span>{t("接力")} {teammateLink(d.replyToBotName)}</span>
            </span>
          ) : null}
          <span className="cete_turn_time">{d.modelUsed.split('/').pop()}</span>
        </div>
        <div className="cete_turn_body">
          {d.reasoning ? (
            <ThinkingBlock text={d.reasoning} live={!d.text} startedAt={d.reasoningStartedAt} thinkingMs={d.reasoningStartedAt ? (d.textStartedAt ?? Date.now()) - d.reasoningStartedAt : undefined} />
          ) : null}
          {d.steps.length > 0 ? <ToolSteps steps={d.steps} live /> : null}
          {renderPermissionNotice(speaker, d.steps)}
          {d.text ? (
            <div className="cete_streaming"><SafeMarkdown text={d.text} /><span className="cete_caret" /></div>
          ) : !d.reasoning && d.steps.length === 0 ? (
            <DivingIndicator label={d.mode === 'agent' ? t("正在下潜，准备调用工具…") : t("正在下潜思考…")} />
          ) : null}
        </div>
      </div>
    )
  }

  const kindKey: 'chat' | 'agent' | 'room' = selectedBot?.kind === 'room' ? 'room' : selectedBot?.mode === 'agent' ? 'agent' : 'chat'
  const showMention = mentionOptions.length > 0
  const showSlash = !showMention && slashOptions.length > 0
  const isBotActivityTab = Boolean(selectedBot?.kind === 'bot' && botTab === 'activity')
  const receivingDm = [...runs.values()].some(r => r?.consultations?.has(selectedId))
  const consultations = useConsultations(
    mainView === 'chat' && selectedBot?.kind === 'bot' ? selectedBot.id : undefined, receivingDm,
  )
  const queuesBehindDm = (receivingDm || consultations.length > 0)
    && selectedBot?.mode === 'agent' && selectedBot.modelConfig?.source !== 'custom'
  const activeTeamActivity = teamActivity && selectedBot && teamActivity.botId === selectedBot.id ? teamActivity : null

  const defaultModelValue = !status
    ? t("连接中…")
    : status.defaultSelection?.model
      ? status.defaultSelection.model
      : status.hasLlm
        ? t("DSH 默认")
        : t("未连接")
  const defaultModelTitle = status?.defaultSelection
    ? `默认模型（DSH 默认）：${status.defaultSelection.provider}/${status.defaultSelection.model}`
    : status?.hasLlm
      ? t("默认模型：跟随 DSH 默认")
      : t("DSH LLM 未连接")

  const renderTeamActivity = (bot: PublicBotRecord) => {
    const items = activeTeamActivity?.items ?? []
    return (
      <div className="cete_activity_wrap" role="tabpanel" aria-label={`${bot.name} 的团队动态`}>
        <div className="cete_activity_bar">
          <div className="cete_activity_note">
            <span className="cete_chip">{t("只读")}</span>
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
            <span>{activityLoading ? t("刷新中…") : t("刷新")}</span>
          </button>
        </div>

        {activityError ? (
          <div className="cete_banner" style={{ width: '100%', margin: 0 }}>
            <span>{activityError}</span>
            <button type="button" className="cete_btn" onClick={() => void loadTeamActivity(bot.id)}>{t("重试")}</button>
          </div>
        ) : activityLoading && !activeTeamActivity ? (
          <div className="cete_hero"><DivingIndicator label={t("正在读取团队动态…")} /></div>
        ) : items.length === 0 ? (
          <div className="cete_hero cete_activity_empty">
            {avatarFor(bot, 64, 'idle')}
            <div className="cete_hero_title">{t("暂无团队动态")}</div>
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
                        <span className="cete_chip" title={t("该角色已不在当前房间成员列表中")}>{t("曾参与")}</span>
                      ) : null}
                      {item.viaDm ? (
                        <span className="cete_handoff_pill" title={`在房间内由 @${item.replyToBotName || '队友'} 通过协作私信委派`}>
                          <Icon name="mail" size={11} strokeWidth={2} />
                          <span>{t("协作私信 · ")}{item.replyToBotName ? teammateLink(item.replyToBotName) : t("队友")}</span>
                        </span>
                      ) : item.replyToBotName ? (
                        <span className="cete_handoff_pill" title={`由 @${item.replyToBotName} 点名接力`}>
                          <Icon name="cornerDownRight" size={11} strokeWidth={2} />
                          <span>{t("接力")} {teammateLink(item.replyToBotName)}</span>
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
                      <span>{t("打开来源房间")}</span>
                      <Icon name="arrowRight" size={12} />
                    </button>
                  </div>
                  <div className="cete_activity_body">
                    {item.text ? <SafeMarkdown text={item.text} /> : null}
                    {failed ? (
                      <div className="cete_err_line">
                        <Icon name="x" size={14} strokeWidth={2.2} />
                        <span>{item.status === 'aborted' ? t("已中止") : item.error || t("执行失败")}</span>
                      </div>
                    ) : null}
                  </div>
                  {meta ? <div className="cete_activity_meta">{meta}</div> : null}
                </article>
              )
            })}
            {activeTeamActivity?.hasMore ? (
              <div className="cete_activity_more">
                {t("已展示最近 {count} 条（共 {total} 条），更早内容请打开对应团队房间查看。", { count: items.length, total: activeTeamActivity.total })}
              </div>
            ) : null}
          </div>
        )}
      </div>
    )
  }

  return (
    <BotMentionProvider bots={bots} onSelectBot={selectItem}>
    <div className="cete_shell" data-sidebar={sidebarOpen}>
      {narrow && sidebarOpen ? <div className="cete_scrim" onClick={() => setSidebarOpen(false)} /> : null}
      {/* ── Sidebar ── */}
      <aside className="cete_sidebar">
        <div className="cete_brand" data-window-drag="">
          <span className="cete_brand_logo"><CeteLogo size={26} active={Boolean(run)} /></span>
          <span className="cete_brand_name">Cete</span>
        </div>

        <button type="button" className="cete_new_btn" onClick={() => setEditorMode({ open: true, target: null, defaultKind: 'bot' })}>
          <Icon name="plus" size={15} />
          <span>{t("新建智能体")}</span>
        </button>

        <div className="cete_search">
          <Icon name="search" size={14} />
          <input placeholder={t("筛选智能体和群聊")} value={search} onChange={e => setSearch(e.target.value)} />
          {search ? <button type="button" className="cete_icon_btn" onClick={() => setSearch('')}><Icon name="close" size={12} /></button> : null}
        </div>

        <WorkspaceNav
          assistantActive={Boolean(selectedBot?.canManageBots)}
          assistantMissing={loaded && !assistant}
          openingAssistant={!loaded || openingAssistant}
          openAssistantChat={openAssistantChat}
          mainView={mainView}
          setMainView={v => { setMainView(v); setWorkspaceTool(null); if (narrow) setSidebarOpen(false) }}
          workspaceTool={workspaceTool}
          setWorkspaceTool={setWorkspaceTool}
          unreadInboxCount={status?.unreadInboxCount ?? 0}
          activeTasksCount={status?.activeTasksCount ?? 0}
        />

        <div className="cete_sidebar_scroll">
          {renderSection('bots', t("智能体"), soloBots, 'bot')}
          {renderSection('rooms', t("群聊"), rooms, 'room')}
        </div>

        <div className="cete_sidebar_foot">
          <div className="cete_foot_model_row" title={defaultModelTitle}>
            <span className="cete_status_dot" data-ok={Boolean(status?.hasLlm)} />
            <div className="cete_foot_model_info">
              <span className="cete_foot_label">{t("默认模型")}</span>
              <span className="cete_foot_text">{defaultModelValue}</span>
            </div>
          </div>
          <div className="cete_foot_actions">
            <button
              ref={settingsTriggerRef}
              type="button"
              className="cete_foot_settings_btn"
              title={t("打开 Cete 设置")}
              aria-haspopup="dialog"
              aria-expanded={settingsOpen}
              onClick={openSettings}
            >
              <Icon name="settings" size={14} />
              <span>{t("设置")}</span>
            </button>
            <button type="button" className="cete_icon_btn" title={t("刷新")} onClick={() => { void refreshAll(); if (selectedId) void loadMessages(selectedId) }}>
              <Icon name="refresh" size={14} />
            </button>
          </div>
        </div>
      </aside>

      {/* ── Main ── */}
      <section className="cete_main">
        <header className="cete_header" data-window-drag="">
          <div className="cete_header_left" data-window-drag-controls="">
            <button type="button" className="cete_icon_btn" title={sidebarOpen ? t("收起侧栏") : t("展开侧栏")} onClick={() => setSidebarOpen(v => !v)}>
              <Icon name="sidebar" size={16} />
            </button>
            {selectedBot ? (
              <>
                <span className="cete_header_title" title={selectedName}>{selectedName}</span>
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
                          title={t("切换团队协作模式")}
                          onClick={() => { setModeMenuOpen(v => !v) }}
                        >
                          <Icon name={meta.icon} size={12} />
                          <span>{t("群聊默认 · ")}{meta.short}</span>
                          <Icon name="chevronDown" size={11} />
                        </button>
                        {modeMenuOpen ? (
                          <div className="cete_pop_menu">
                            {(['relay', 'coordinator', 'roundtable', 'once'] as RoomMode[]).map((m) => {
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
                {run && !run.waiting ? <span className="cete_chip cete_header_status" role="status">{run.label}</span> : null}
                </div>
              </>
            ) : <span className="cete_header_title">Cete</span>}
          </div>
          {selectedBot ? (
            <div className="cete_header_actions" data-window-drag-controls="">
              {selectedBot.kind === 'room' ? (
                <button
                  type="button"
                  className="cete_proj_drawer_toggle"
                  aria-expanded={projectDrawerOpen}
                  data-active={projectDrawerOpen}
                  title={t("群聊面板（备忘、共享目录与成员）")}
                  onClick={() => { setProjectDrawerOpen(v => !v); setModeMenuOpen(false) }}
                >
                  <span className="cete_member_stack" aria-hidden="true">
                    {roomMembers.slice(0, 4).map(m => (
                      <span key={m.id} className="cete_member_stack_item">{avatarFor(m, 20, botStateFor(m.id).state)}</span>
                    ))}
                  </span>
                  <span className="cete_member_count" aria-hidden="true">{roomMembers.length}</span>
                  <span>{t("群聊面板")}</span>
                </button>
              ) : null}
              <details key={selectedBot.id} className="cete_header_more">
                <summary className="cete_icon_btn" aria-label={t("更多会话操作")}>⋯</summary>
                <div className="cete_pop_menu">
                  <button type="button" className="cete_pop_opt" onClick={event => {
                    event.currentTarget.closest('details')?.removeAttribute('open')
                    setEditorMode({ open: true, target: selectedBot })
                  }}>{t("编辑")}</button>
                  <button type="button" className="cete_pop_opt" disabled={sending || compacting || loadingEarlier || isBotActivityTab || messages.length <= 4} onClick={event => {
                    event.currentTarget.closest('details')?.removeAttribute('open')
                    if (!selectedBot) return
                    setCompacting(true)
                    void ceteApi.compactHistory(selectedBot.id, Math.min(6, Math.max(2, Math.floor(messages.length / 2))))
                      .then(res => {
                        if (res.compaction) {
                          setCompaction(res.compaction)
                          setCompactionExpanded(true)
                        }
                      })
                      .catch(err => setBannerError(err instanceof Error ? err.message : String(err)))
                      .finally(() => setCompacting(false))
                  }}>{compacting ? t("正在压缩…") : t("压缩上下文")}</button>
                  <button type="button" className="cete_pop_opt" disabled={sending || loadingEarlier || isBotActivityTab || messages.length === 0} onClick={event => {
                    event.currentTarget.closest('details')?.removeAttribute('open')
                    void handleClearMessages()
                  }}>{t("清空记录")}</button>
                </div>
              </details>
            </div>
          ) : null}
        </header>

        {mainView === 'memory' ? (
          <MemoryCenter
            bots={bots}
            onEditBot={bot => setEditorMode({ open: true, target: bot })}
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
        {selectedBot?.kind === 'bot' ? (
          <div className="cete_thread_tabs" role="tablist" aria-label={t("智能体视图切换")}>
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
                <span>{t("消息")}</span>
              </button>
              <button
                type="button"
                role="tab"
                className="cete_segment_opt"
                aria-selected={botTab === 'activity'}
                data-active={botTab === 'activity'}
                onClick={() => setBotTab('activity')}
              >
                <span>{t("团队动态")}</span>
                {activeTeamActivity && activeTeamActivity.total > 0 ? (
                  <span className="cete_tab_count">{activeTeamActivity.total}</span>
                ) : null}
              </button>
            </div>
          </div>
        ) : null}

        {!isBotActivityTab && consultations.length > 0 ? (
          <div className="cete_consult_list">
            {consultations.map(task => (
              <ConsultationCard
                key={task.id} task={task} requester={botById.get(task.requesterId)}
                origin={botById.get(task.conversationId)} onSelect={selectItem}
              />
            ))}
          </div>
        ) : null}

        {selectedBot?.kind === 'room' && sending && relayQueue ? (
          <RelayRibbon queue={relayQueue} run={run} bots={botById} onStop={handleStop} />
        ) : null}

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
          onWheel={event => {
            if (event.deltaY < 0 && event.currentTarget.scrollTop > 0) setAtBottom(false)
          }}
        >
          <div className="cete_thread">
            {!loaded ? (
              <div className="cete_hero"><DivingIndicator label={t("加载中…")} /></div>
            ) : !selectedBot ? (
              <div className="cete_hero">
                <BotAvatar preset="pod" seed="pod" color="#1e3a8a" letter="C" size={88} animate />
                <div className="cete_hero_title">{t("欢迎来到 Cete")} </div>
                <div className="cete_hero_desc">{t("创建你的第一个智能体或团队，自由指定系统提示词、DSH 模型或自定义端点。")}</div>
                <button type="button" className="cete_btn cete_btn_primary" onClick={() => setEditorMode({ open: true, target: null, defaultKind: 'bot' })}>
                  <Icon name="plus" size={14} /> 创建智能体
                </button>
              </div>
            ) : isBotActivityTab && selectedBot ? (
              renderTeamActivity(selectedBot)
            ) : !historyReady && messages.length === 0 ? (
              <div className="cete_hero">
                {historyError ? (
                  <><div role="alert">{historyError}</div><button type="button" className="cete_btn" onClick={() => void loadMessages(selectedId)}>{t("重试加载对话")}</button></>
                ) : <DivingIndicator label={t("正在加载对话…")} />}
              </div>
            ) : messages.length === 0 && !sending ? (
              <div className="cete_hero">
                {avatarFor(selectedBot, 88, botStateFor(selectedBot.id).state, true)}
                <div className="cete_hero_title">{selectedName}</div>
                <div className="cete_hero_desc">
                  {selectedDescription || (selectedBot.kind === 'room'
                    ? t("输入消息让成员轮流发言，或用 @名字 点名。")
                    : (selectedBot.mode === 'agent' ? t("Agent 按执行权限使用文件和宿主工具。可在高级设置中调整。") : t("Chat 可以分析材料并给出建议。需要修改文件时，请选择 Agent。")))}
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
                {selectedBot.canManageBots ? (
                  <div className="cete_butler_grid" aria-label={t("Cete 管家快捷能力")}>
                    {BUTLER_QUICK_PROMPTS.map(item => (
                      <button
                        key={item.id}
                        type="button"
                        className="cete_butler_card"
                        disabled={sending}
                        onClick={() => {
                          setComposerText(t(item.prompt))
                          requestAnimationFrame(() => textareaRef.current?.focus())
                        }}
                      >
                        <span className="cete_butler_card_title">{t(item.title)}</span>
                        <div className="cete_butler_card_desc">{t(item.desc)}</div>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="cete_suggest">
                    {SUGGESTIONS[kindKey].map(s => (
                      <button key={s} type="button" className="cete_suggest_item" onClick={() => void handleSend(s)} disabled={sending}>
                        <Icon name="sparkle" size={13} />
                        <span>{s}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <>
                {hasEarlier ? (
                  <button type="button" className="cete_btn" disabled={loadingEarlier} onClick={() => void loadMessages(selectedId, messages[0]?.seq)}>
                    {loadingEarlier ? t("正在加载…") : t("加载更早的消息")}
                  </button>
                ) : null}
                {historyError ? <div role="alert" className="cete_hint">{historyError}</div> : null}
                {(() => {
                  const dividerBar = compaction ? (
                    <div key="cete-compaction-bar" className="cete_compact_bar" data-open={compactionExpanded}>
                      <button
                        type="button"
                        className="cete_compact_head"
                        onClick={() => setCompactionExpanded(v => !v)}
                      >
                        <Icon name="history" size={13} />
                        <span>{t("已压缩早期 {count} 条对话（截至 #{seq}）", { count: compaction.summarizedCount, seq: compaction.upToSeq })}</span>
                        <span className="cete_compact_toggle">{compactionExpanded ? t("收起摘要") : t("查看摘要")}</span>
                      </button>
                      {compactionExpanded ? (
                        <div className="cete_compact_body">
                          <SafeMarkdown text={compaction.summary} />
                        </div>
                      ) : null}
                    </div>
                  ) : null
                  let inserted = false
                  const rendered: React.ReactNode[] = []
                  if (dividerBar && messages.length > 0 && messages[0]!.seq > compaction!.upToSeq) {
                    rendered.push(dividerBar)
                    inserted = true
                  }
                  for (let i = 0; i < messages.length; i += 1) {
                    const msg = messages[i]!
                    rendered.push(msg.role === 'user' ? renderUserMessage(msg) : renderBotMessage(msg))
                    const anchoredSuggestions = pendingSuggestions.filter(s => s.sourceMessageId === msg.id)
                    if (anchoredSuggestions.length > 0) {
                      rendered.push(
                        <MemorySuggestionList
                          key={`mem-sug-${msg.id}`}
                          suggestions={anchoredSuggestions}
                          bots={bots}
                          onResolved={() => {
                            void refreshPendingSuggestions(selectedId)
                            void refreshStatusAndSkills()
                          }}
                        />,
                      )
                    }
                    if (dividerBar && !inserted && msg.seq <= compaction!.upToSeq && (i === messages.length - 1 || messages[i + 1]!.seq > compaction!.upToSeq)) {
                      rendered.push(dividerBar)
                      inserted = true
                    }
                  }
                  const msgIds = new Set(messages.map(m => m.id))
                  const unanchored = pendingSuggestions.filter(s => !s.sourceMessageId || !msgIds.has(s.sourceMessageId))
                  if (unanchored.length > 0) {
                    rendered.push(
                      <MemorySuggestionList
                        key="mem-sug-tail"
                        suggestions={unanchored}
                        bots={bots}
                        onResolved={() => {
                          void refreshPendingSuggestions(selectedId)
                          void refreshStatusAndSkills()
                        }}
                      />,
                    )
                  }
                  return rendered
                })()}
                {run?.targetId === selectedBot.id && draft ? renderDraft(draft) : sending && run?.targetId === selectedBot.id ? (
                  <div className="cete_turn" data-role="bot"><DivingIndicator label={t("正在连接…")} /></div>
                ) : null}
              </>
            )}
          </div>
        </div>
        ) : null}

        {!isBotActivityTab && !atBottom && (messages.length > 0 || draft) ? (
          <button type="button" className="cete_jump" onClick={scrollToBottom} title={t("回到底部")}>
            <Icon name="arrowDown" size={15} />
          </button>
        ) : null}

        {selectedBot && !isBotActivityTab ? (
          <div className="cete_composer_wrap">
            {run?.waiting ? <div className="cete_waiting" role="status">{run.label}</div> : queuesBehindDm ? (
              <div className="cete_waiting" role="status">{t("{name} 正在执行团队任务，私信将排队回复。", { name: selectedName })}</div>
            ) : null}
            <BackgroundTasks
              key={selectedId}
              conversationId={selectedId}
              sending={sending}
              activeCount={status?.activeTasksCount ?? 0}
              loadMessages={loadMessages}
              refreshAll={refreshAll}
              onError={setBannerError}
              onOpen={() => setMainView('tasks')}
            />
            {queuedMessages.length > 0 ? (
              <div className="cete_queue_bar" aria-label={t("排队待发消息")}>
                {queuedMessages.map((item) => {
                  const isEditing = editingQueue?.id === item.id
                  const saveEdit = async () => {
                    if (!editingQueue) return
                    const trimmed = editingQueue.text.trim()
                    if (!trimmed && item.attachmentIds.length === 0) return
                    if (await updateQueuedMessage(item.id, trimmed)) {
                      setEditingQueue(current => current === editingQueue ? null : current)
                    }
                  }
                  return (
                    <div key={item.id} className="cete_queue_item">
                      <span className="cete_queue_lead" aria-hidden="true">
                        <Icon name="dshQueue" size={14} />
                      </span>
                      {isEditing ? (
                        <input
                          type="text"
                          className="cete_queue_input"
                          aria-label={t("编辑排队消息")}
                          value={editingQueue.text}
                          autoFocus
                          onChange={(e) => setEditingQueue({ id: item.id, text: e.target.value })}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                              e.preventDefault()
                              saveEdit()
                            } else if (e.key === 'Escape') {
                              e.preventDefault()
                              setEditingQueue(null)
                            }
                          }}
                        />
                      ) : (
                        <span className="cete_queue_text" title={item.text || item.fileNames.join(', ')}>
                          {item.error ? `${item.error} · ` : ''}{item.text || `[${item.fileNames.join(', ')}]`}
                        </span>
                      )}
                      <div className="cete_queue_actions">
                        {isEditing ? (
                          <>
                            <button
                              type="button"
                              className="cete_queue_action_btn"
                              data-tooltip={t("保存")}
                              aria-label={t("保存排队消息")}
                              disabled={!editingQueue.text.trim() && item.attachmentIds.length === 0}
                              onClick={saveEdit}
                            >
                              <Icon name="check" size={14} />
                            </button>
                            <button
                              type="button"
                              className="cete_queue_action_btn"
                              data-tooltip={t("取消")}
                              aria-label={t("取消编辑")}
                              onClick={() => setEditingQueue(null)}
                            >
                              <Icon name="close" size={14} />
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              className="cete_queue_action_btn"
                              data-tooltip={t("编辑")}
                              aria-label={t("编辑排队消息")}
                              onClick={() => setEditingQueue({ id: item.id, text: item.text })}
                            >
                              <Icon name="dshEdit" size={14} />
                            </button>
                            <button
                              type="button"
                              className="cete_queue_action_btn"
                              data-tooltip={t("删除")}
                              aria-label={t("删除排队消息")}
                              onClick={() => removeQueuedMessage(item.id)}
                            >
                              <Icon name="dshTrash" size={14} />
                            </button>
                            <button
                              type="button"
                              className="cete_queue_action_btn"
                              data-tooltip={item.error ? t("重新发送") : t("优先发送")}
                              aria-label={item.error ? t("重新发送") : t("优先发送")}
                              onClick={() => sendQueuedNow(item.id)}
                            >
                              <Icon name="dshSend" size={14} />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            ) : null}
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
              ) : showSlash ? (
                <div className="cete_mention_pop" role="listbox" aria-label={t("快捷技能")}>
                  {slashOptions.map((sk, i) => (
                    <button
                      key={sk.id}
                      type="button"
                      className="cete_mention_opt"
                      data-active={i === mentionIdx % slashOptions.length}
                      onMouseDown={(e) => { e.preventDefault(); applySlashSkill(sk) }}
                    >
                      <Icon name="sparkle" size={14} />
                      <span>/{sk.name}</span>
                      <span className="cete_mention_desc">{sk.description}</span>
                    </button>
                  ))}
                </div>
              ) : null}

              {selectedSkillIds.length > 0 ? (
                <div className="cete_att_list">
                  {selectedSkillIds.map(sid => {
                    const sk = skills.find(s => s.id === sid)
                    if (!sk) return null
                    return (
                      <span key={sid} className="cete_skill_tag">
                        <Icon name="sparkle" size={12} />
                        <span>{sk.name}</span>
                        <button type="button" className="cete_icon_btn cete_icon_btn_xs" onClick={() => setSelectedSkillIds(prev => prev.filter(x => x !== sid))}>
                          <Icon name="close" size={11} />
                        </button>
                      </span>
                    )
                  })}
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
                  if (showSlash) {
                    if (e.key === 'ArrowDown') { e.preventDefault(); setMentionIdx(i => i + 1); return }
                    if (e.key === 'ArrowUp') { e.preventDefault(); setMentionIdx(i => (i - 1 + slashOptions.length) % slashOptions.length); return }
                    if (e.key === 'Enter' || e.key === 'Tab') {
                      e.preventDefault()
                      const pick = slashOptions[mentionIdx % slashOptions.length]
                      if (pick) applySlashSkill(pick)
                      return
                    }
                  }
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault()
                    void sendComposer()
                  }
                }}
                placeholder={selectedBot.kind === 'room'
                  ? t("给「{name}」发消息（@ 点名，/ 调用技能）…", { name: selectedBot.name })
                  : t("给 {name} 发消息（/ 调用技能）…", { name: selectedName })}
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
                  <div className="cete_pop_anchor" onBlur={e => {
                    if (!e.currentTarget.contains(e.relatedTarget)) setToolsOpen(false)
                  }} onKeyDown={e => { if (e.key === 'Escape') { setToolsOpen(false); textareaRef.current?.focus() } }}>
                    <button type="button" className="cete_icon_btn cete_tools_toggle" aria-expanded={toolsOpen}
                      title={t("消息工具")} aria-label={t("消息工具")} onClick={() => setToolsOpen(open => !open)}>
                      {uploading ? <span className="cete_spinner" /> : <Icon name="plus" size={17} />}
                    </button>
                    {toolsOpen ? (
                      <div className="cete_pop_menu cete_tools_menu" onClick={() => setToolsOpen(false)}>
                        <button type="button" className="cete_pop_opt" disabled={uploading} onClick={() => fileInputRef.current?.click()}>
                          <span className="cete_pop_opt_title"><Icon name="paperclip" size={14} />{t("添加附件")}</span>
                        </button>
                        {selectedBot.kind === 'room' ? (
                          <button type="button" className="cete_pop_opt" onClick={() => insertShortcut('@')}>
                            <span className="cete_pop_opt_title"><Icon name="users" size={14} />{t("点名成员 @")}</span>
                          </button>
                        ) : null}
                        {skills.length ? (
                          <button type="button" className="cete_pop_opt" onClick={() => insertShortcut('/')}>
                            <span className="cete_pop_opt_title"><Icon name="book" size={14} />{t("调用技能 /")}</span>
                          </button>
                        ) : null}
                        {selectedBot.kind === 'room' ? (
                          <>
                            <div className="cete_tools_heading">{t("仅本条消息 · 发送后恢复群聊默认")}</div>
                            {DISPATCH_OPTIONS.map(option => (
                              <button key={option.mode} type="button" className="cete_pop_opt" data-active={dispatchMode === option.mode}
                                onClick={() => { setDispatchMode(option.mode); textareaRef.current?.focus() }}>
                                <span className="cete_pop_opt_title"><Icon name={option.icon} size={14} />{option.label}</span>
                                <span className="cete_pop_opt_desc">{option.hint}</span>
                              </button>
                            ))}
                          </>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                  {selectedBot.kind === 'room' && dispatchOption ? (
                    <button type="button" className="cete_dispatch_tag" title={t("取消本次安排，恢复群聊默认")} onClick={() => setDispatchMode('chat')}>
                      <Icon name={dispatchOption.icon} size={13} />{dispatchOption.label}<Icon name="close" size={12} />
                    </button>
                  ) : null}
                  <span className="cete_composer_hint">{sending ? t("Enter 加入排队 · Shift+Enter 换行") : t("Enter 发送 · Shift+Enter 换行")}</span>
                </div>
                <div className="cete_composer_right">
                  {sending && (composerText.trim() || pendingAtts.length > 0) ? (
                    <button
                      type="button"
                      className="cete_btn"
                      disabled={uploading}
                      onClick={() => void sendComposer()}
                      title={t("加入发送队列")}
                    >
                      {t("排队发送")}
                    </button>
                  ) : null}
                  {sending && run?.recovering ? null : sending ? (
                    <button type="button" className="cete_send" data-stop="true" onClick={() => handleStop()} title={t("停止")}>
                      <Icon name="stop" size={18} />
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="cete_send"
                      disabled={uploading || (!composerText.trim() && pendingAtts.length === 0)}
                      onClick={() => void sendComposer()}
                      title={t("发送")}
                    >
                      <Icon name="arrowUp" size={16} strokeWidth={2.2} />
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        ) : null}
        </div>
        {selectedBot?.kind === 'room' && projectDrawerOpen ? (
          <ProjectDrawer
            room={selectedBot}
            members={roomMembers}
            onSaved={updated => setBots(prev => prev.map(b => b.id === updated.id ? updated : b))}
            onEditRoom={() => setEditorMode({ open: true, target: selectedBot })}
            onMention={name => insertMention(name)}
            onOpenBot={id => selectItem(id)}
            onClose={() => setProjectDrawerOpen(false)}
          />
        ) : null}
        </div>
        )}
      </section>

      {saveMemoryTarget && selectedBot ? (
        <SaveMemoryModal
          initialContent={saveMemoryTarget.text}
          conversation={selectedBot}
          sourceMessageId={saveMemoryTarget.messageId}
          bots={bots}
          onClose={() => setSaveMemoryTarget(null)}
          onSaved={() => void refreshStatusAndSkills()}
        />
      ) : null}
      {saveSkillTarget && selectedBot ? (
        <SaveSkillModal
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
          bots={bots}
          skills={skills}
          onClose={() => setWorkspaceTool(null)}
          onEditBot={bot => { setWorkspaceTool(null); setEditorMode({ open: true, target: bot }) }}
          onSelect={id => { setWorkspaceTool(null); selectItem(id); setHistoryRefresh(value => value + 1) }}
        />
      ) : null}

      {editorMode.open ? (
        <BotEditorModal
          openPermissions={editorMode.permissions}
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
          className="cete_backdrop"
          onClick={(e) => { if (e.target === e.currentTarget) closeSettings() }}
        >
          <div
            className="cete_modal cete_settings_modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cete-settings-title"
          >
            <ConfigPage
              view="page"
              form={configForm}
              onClose={closeSettings}
              closeBtnRef={settingsCloseBtnRef}
            />
          </div>
        </div>
      ) : null}

      {clearConfirmBot ? (
        <ConfirmDialog
          title={t("清空对话记录")}
          message={`确定要清空「${clearConfirmBot.name}」的全部对话记录吗？此操作无法撤销。`}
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
