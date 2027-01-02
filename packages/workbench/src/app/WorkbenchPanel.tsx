import { retainError } from '../api/http.ts'
import { sessionWorkspace } from '@cete/contracts/sessions/workspace.ts'
import { Notice } from '../components/ui/Notice.tsx'
import { BUTLER_ID, BUTLER_SYSTEM_PROMPT, butlerProfile } from '@cete/contracts/butler.ts'
import { visibleSessions } from '../features/sessions/sessionList.ts'
import type { WindowCommand } from '@cete/contracts/desktop.ts'
import { legacySessionId } from '@cete/contracts/sessions/catalog.ts'
import { useWorkbenchPreferences } from '../preferences/workbenchPreferences.ts'
import { usePersistedDrafts } from '../features/sessions/usePersistedDrafts.ts'
import { useWorkSessions, type WorkSession } from '../features/sessions/useWorkSessions.ts'
import { SessionBrowser, SessionHandoff } from '../features/sessions/SessionBrowser.tsx'
import { sidebarTargets, ConversationSidebar } from '../features/sessions/ConversationSidebar.tsx'
import { shortcutFor, type Shortcut } from '../components/ui/shortcuts.ts'
import { ConnectDialog, ConnectModel } from '../features/models/ConnectModel.tsx'
import { modelsUnavailable } from '../features/models/modelLabels.ts'
import { SessionOperation } from '../features/sessions/SessionActions.tsx'
import { useReadReceipts } from '../features/sessions/useReadReceipts.ts'
import { displayError, displayBotDescription, displayRosterName, getLocale, t, useLocaleRefresh } from '../i18n/index.ts'
import { WorkspaceNav } from './WorkspaceNav.tsx'
import { useExpandedReplies } from '../features/conversation/replyPreferences.ts'
import { useRunStream } from '../features/conversation/useRunStream.ts'
import { HostToolsDialog } from '../features/workspace/HostToolsDialog.tsx'
import { ScheduleEditor } from '../features/tasks/ScheduleEditor.tsx'
import { TooltipLayer } from '../components/ui/TooltipLayer.tsx'
import { MemoryCenter } from '../features/memory/MemoryCenter.tsx'
import { SaveMemoryModal } from '../features/memory/SaveMemoryModal.tsx'
import { PluginPage } from '../features/plugins/PluginCenter.tsx'
import { refreshInstalledPlugins } from '../features/plugins/pluginContributions.ts'
import { SaveSkillModal } from '../features/skills/SaveSkillModal.tsx'
import { StudioProgress } from '../features/conversation/StudioProgress.tsx'
import { StudioReport } from '../features/conversation/StudioReport.tsx'
import type { StudioRun } from '@cete/contracts/studios.ts'
import { RelayRibbon } from '../features/conversation/RelayRibbon.tsx'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { PublicBotRecord, TaskIssue } from '@cete/contracts/types.ts'
import { ceteApi, type BotSavePayload } from '../api/index.ts'
import { BotAvatar, avatarFor } from '../components/avatars/avatars.tsx'
import { DeleteBotDialog } from '../features/agents/DeleteBotDialog.tsx'
import { BotEditorModal } from '../features/agents/BotEditorModal.tsx'
import { AgentOverview } from '../features/agents/AgentPage.tsx'
import { DivingIndicator } from '../features/conversation/chatParts.tsx'
import { ConfigPage, type ConfigPageForm } from '../features/settings/ConfigPage.tsx'
import { ConfirmDialog } from '../components/ui/ConfirmDialog.tsx'
import { Dialog } from '../components/ui/Dialog.tsx'
import { HostQuestion } from './HostQuestion.tsx'
import { Tabs } from '../components/ui/Tabs.tsx'
import { Icon } from '../components/ui/icons.tsx'
import { BotInlineChip, BotMentionProvider, MemberLabel } from '../components/markdown/markdown.tsx'
import { ConsultationCard, useConsultations } from '../features/conversation/ConsultationCard.tsx'
import { BackgroundTasks, useConversationTasks } from '../features/tasks/BackgroundTasks.tsx'
import { focusTask } from '../features/tasks/useTaskCenter.ts'
import { TasksInboxPanel } from '../features/tasks/TasksInboxPanel.tsx'
import { SidePanel } from '../features/workspace/SidePanel.tsx'
import { SessionFolders } from '../features/workspace/ProjectPicker.tsx'
import { ProjectDrawer } from '../features/workspace/ProjectDrawer.tsx'
import { attentionIndicators } from '../features/attention/indicators.ts'
import { sessionActivity } from '../features/attention/sessionActivity.ts'
import { playChime } from '../features/attention/chime.ts'
import { useNavigation } from './useNavigation.ts'
import { ensureCeteStyles } from '../styles/index.ts'
import { DamageNotice } from '../features/attention/DamageNotice.tsx'
import { ApprovalCard } from '../features/attention/ApprovalCard.tsx'
import { RunningCommands } from '../features/conversation/RunningCommands.tsx'
import { useAttention } from '../features/attention/useAttention.ts'
import { DeliveryQueue } from '../features/conversation/DeliveryQueue.tsx'
import { useConversationState } from '../features/conversation/conversation.ts'
import { Guide } from '../features/onboarding/Guide.tsx'
import { StarterList, type Starter } from '../features/onboarding/StarterList.tsx'
import { STARTER_PROMPTS } from '../features/onboarding/starterPrompts.ts'
import { MessageComposer, type Arrangement } from '../features/conversation/MessageComposer.tsx'
import { useWorkspaceLinks } from '../features/workspace/useWorkspaceLinks.ts'
import { isRoomView, useInspector } from '../features/workspace/useInspector.ts'
import { useSideQuestion } from '../features/workspace/useSideQuestion.ts'
import { InspectorBody } from '../features/workspace/InspectorBody.tsx'
import { TeamActivity } from '../features/teams/TeamActivity.tsx'
import { SidebarResize } from '../components/ui/SidebarResize.tsx'
import { ButlerWizard } from '../features/onboarding/ButlerWizard.tsx'
import { PageChrome } from '../components/ui/PageFrame.tsx'
import { TaskWelcome } from '../features/onboarding/TaskWelcome.tsx'
import { WelcomeTide } from '../features/onboarding/WelcomeTide.tsx'
import { ConversationHeader } from '../features/conversation/ConversationHeader.tsx'
import { MessageList } from '../features/conversation/MessageList.tsx'

import { useTaskJump } from '../features/tasks/useTaskJump.ts'
import { useConversationScroll } from '../features/conversation/useConversationScroll.ts'
import { usePaneLayout } from './usePaneLayout.ts'
import { useTeamActivity } from '../features/teams/useTeamActivity.ts'
import { useWorkbenchCatalog } from './useWorkbenchCatalog.ts'
import { usePendingSuggestions } from '../features/memory/usePendingSuggestions.ts'

export interface WorkbenchPanelProps {
  viewer?: import('../features/sessions/Viewer.tsx').ViewerIdentity
  configForm: ConfigPageForm
  needsCredential?: boolean
}

const EMPTY_SKILLS: string[] = []
const DEFAULT_ARRANGEMENT: Arrangement = { mode: 'chat' }

export function WorkbenchPanel({ configForm, viewer, needsCredential }: WorkbenchPanelProps) {
  useLocaleRefresh()
  ensureCeteStyles()

  const { status, bots, skills, loaded, selectedId, setSelectedId, globalError, setGlobalError,
    refreshAll, refreshStatusAndSkills, updateBot } = useWorkbenchCatalog()
  const selectedBot = bots.find(bot => bot.id === selectedId) ?? null
  const { atBottom, setAtBottom, scrollRef, attachScroller, handleScroll, scrollToBottom,
    followHistory, cancelFollow } = useConversationScroll()
  const prefs = useWorkbenchPreferences()
  useEffect(() => { void refreshInstalledPlugins() }, [])
  const sessionState = useWorkSessions(selectedId, prefs)
  const sessionId = sessionState.scope.sessionId
  const [studio, setStudio] = useState<StudioRun>()
  const studioRun = studio && studio.conversationId === selectedId && !sessionState.active?.draft && !sessionState.unavailable &&
    (studio.sessionId ?? legacySessionId(selectedId)) === (sessionId ?? legacySessionId(selectedId)) ? studio : undefined
  const archived = sessionState.active?.archivedAtMs !== undefined
  const [handoff, setHandoff] = useState<false | true | string>(false)
  const expandedReplies = useExpandedReplies()
  const [arrangement, setArrangement, , arrangeFor] = useConversationState<Arrangement>(sessionState.key, DEFAULT_ARRANGEMENT)
  const [hostTools, setHostTools] = useState(false)
  const [selectedSkillIds, setSelectedSkillIds, , setSkillsFor] = useConversationState(sessionState.key, EMPTY_SKILLS)
  const [saveMemoryTarget, setSaveMemoryTarget] = useState<{ messageId?: string; text: string } | null>(null)
  const [saveSkillTarget, setSaveSkillTarget] = useState<{ messageId?: string; text: string } | null>(null)
  const shell = useRef<HTMLDivElement>(null)
  const {
    mainView, setMainView, openPage, memoryCloseGuard,
    agentPage, setAgentPage, agentCloseGuard, openAgent, editorMode, setEditorMode,
    settingsSection, openSettings, closeSettings, pluginTab, openPlugins,
    taskView, openTasks,
  } = useNavigation(shell)
  const draftFolder = sessionState.active?.folderId
  const panel = useInspector(sessionState.key + (draftFolder === undefined ? '' : '/' + draftFolder), selectedBot?.kind === 'room', mainView === 'chat')
  const side = useSideQuestion(sessionState.key, sessionState.refresh)
  const { narrow, covered, sidebarOpen, setSidebarOpen } = usePaneLayout(shell, panel.layout)
  useLayoutEffect(() => { if (narrow && mainView !== 'chat') setSidebarOpen(false) }, [mainView, narrow, setSidebarOpen])
  const botTab = panel.section === 'activity' ? 'activity' : 'messages'
  const { activeTeamActivity, activityLoading, activityError, loadTeamActivity, refreshAfterRoomRun } =
    useTeamActivity(selectedId, selectedBot, botTab)
  const { roomView } = panel
  const projectDrawerOpen = isRoomView(panel.section)
  const setProjectDrawerOpen = useCallback((open: boolean) => {
    if (open) panel.select('overview')
    else panel.close()
  }, [panel.select, panel.close])
  const [taskFocus, setTaskFocus] = useState<Pick<TaskIssue, 'conversationId' | 'taskId' | 'sessionId'>>()
  const [chatFocus, setChatFocus] = useState<{ key: string; approvalId?: string }>()


  const [wizard, setWizard] = useState<'mine' | 'single' | 'team' | null>(null)
  const [memoryNotice, setMemoryNotice] = useState('')
  useEffect(() => {
    if (!memoryNotice) return
    const timeout = setTimeout(() => setMemoryNotice(''), 6000)
    return () => clearTimeout(timeout)
  }, [memoryNotice])
  useEffect(() => { setMemoryNotice('') }, [selectedId])
  const [memoryRevision, setMemoryRevision] = useState(0)
  // The session whose send is waiting for a model, then the one to send as soon as the key is in place.
  const [keyPrompt, setKeyPrompt] = useState('')
  const [resumeSend, setResumeSend] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<PublicBotRecord>()
  const [clearConfirmBot, setClearConfirmBot] = useState<PublicBotRecord | null>(null)
  const [clearingMessages, setClearingMessages] = useState(false)
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null)
  const selectItem = useCallback((id: string) => {
    if (!setMainView('chat', () => selectItem(id))) return
    setJump(undefined)
    setAtBottom(true)
    setSelectedId(id)
    if (narrow) setSidebarOpen(false)
    return true
  }, [narrow, setAtBottom, setMainView])

  const teammateLink = (name: string, id?: string) => {
    const bot = bots.find(b => b.kind === 'bot' && (id ? b.id === id : b.name === name))
    return bot ? <BotInlineChip bot={bot} onSelect={selectItem} compact /> : '@' + name
  }

  const selectedIdRef = useRef<string>('')
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)

  selectedIdRef.current = selectedId
  const selectedName = displayRosterName(selectedBot)
  const showWelcome = Boolean(selectedBot?.id === BUTLER_ID &&
    selectedBot.canManageBots && !sessionState.active?.project && !sessionState.active?.workspace && !sessionState.active?.draft && !sessionState.active?.archivedAtMs)
  const selectedDescription = displayBotDescription(selectedBot ?? undefined)
  const botById = useMemo(() => new Map(bots.map(b => [b.id, b])), [bots])

  const { pendingSuggestions, refreshPendingSuggestions, sessionScoped, savedSources, indexedSource } = usePendingSuggestions(mainView === 'chat' && !sessionState.unavailable && sessionState.active?.contextMode !== 'clean' && !sessionState.active?.draft ? selectedId : '', sessionId)

  const conversation = useRunStream(selectedId, sessionState.scope, selectedBot, scrollRef,
    setAtBottom, !sessionState.unavailable, async (target, session, ended) => {
      if (ended && !sessionState.sorted.find(row => row.id === session)?.muted) playChime(ended)
      await refreshAll()
      void sessionState.refresh(target.id)
      void refreshPendingSuggestions(target.id)
      if (target.kind === 'room') await refreshAfterRoomRun(target.id)
    })
  const { messages, historyReady, historyError, loadingEarlier, scrollAnchor, loadMessages,
    resetHistory, setHistoryRefresh, setComposerText, sending, run, runs, relayQueue, drafts, bannerError,
    setBannerError, stopping } = conversation
  const emptyOriginal = sessionState.active?.legacy && !sessionState.active.messageCount && historyReady && !messages.length && !sending
  const sessions = {
    ...sessionState,
    switching: sessionState.switching || conversation.uploading,
    openProject: async (path?: string) => {
      if (conversation.uploadTargets.current.has(sessionState.key)) return
      const next = await sessionState.openProject(path)
      if (emptyOriginal && next) {
        conversation.moveDraft(next)
        arrangeFor(next, arrangement)
        setSkillsFor(next, selectedSkillIds)
        setArrangement(DEFAULT_ARRANGEMENT)
        setSelectedSkillIds(EMPTY_SKILLS)
      }
      if (next) focusDraft.current = next
      else if (selectedIdRef.current === selectedId) requestAnimationFrame(() => textareaRef.current?.focus({ preventScroll: true }))
      return next
    },
    sorted: visibleSessions(sessionState, id =>
      Boolean(conversation.draftTexts.get(id)?.trim() || conversation.attachmentsById.get(id)?.length ||
        conversation.uploadTargets.current.has(id))),
  }
  const startPlan = async () => {
    try {
      await sessions.setPlanMode(false)
    } catch (error) {
      setBannerError(retainError(error))
      return
    }
    // Files and quotes in the composer belong to the next message.
    await conversation.handleSend(t("I agree with this plan. Go ahead with it."), undefined, 'chat', undefined, [], [])
  }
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
  const openHistory = (target: string, session?: string, messageId?: string) => {
    if (!selectItem(target)) return
    const targetSession = session ?? legacySessionId(target)
    sessions.choose(target, targetSession)
    if (messageId) startMessage(target, session, messageId)
    else setHistoryRefresh(value => value + 1)
  }
  // A launch from Settings can arrive before React mounts the new session's composer.
  const focusDraft = useRef<string | undefined>(undefined)
  useLayoutEffect(() => {
    if (focusDraft.current !== sessions.key || mainView !== 'chat' || sessions.unavailable || sessions.pending) return
    focusDraft.current = undefined
    textareaRef.current?.focus({ preventScroll: true })
  }, [sessions.key, mainView, sessions.unavailable, sessions.pending])
  const startSession = (target: string, text?: string, source?: string | null) => {
    if (!selectItem(target)) return
    // A handoff starts clean. Only the explicitly selected text crosses targets.
    const draftKey = sessions.start(target, text ? 'clean' : undefined, text ? null : source)
    if (text) conversation.setTextForId(draftKey, text)
    setHandoff(false)
    focusDraft.current = draftKey
  }
  const { jump, jumpMissing, startJump, startMessage, setJump } = useTaskJump(
    selectedId, sessions.key, mainView === 'chat', scrollRef, setAtBottom, conversation,
  )
  const [compactionExpanded, setCompactionExpanded] = useState(false)
  const [compactingKey, setCompactingKey] = useState('')
  const canCompact = !archived && !sending && !compactingKey && !loadingEarlier && messages.length > 4
  const compactEarlier = async () => {
    if (!selectedBot || compactingKey) return
    setCompactingKey(sessions.key)
    try {
      const { compaction } = await ceteApi.compactHistory(selectedBot.id, Math.min(6, Math.max(2, Math.floor(messages.length / 2))), sessionId)
      if (!compaction) return
      conversation.setCompaction(compaction)
      setCompactionExpanded(true)
    } catch (err) {
      setBannerError(retainError(err))
    } finally {
      setCompactingKey('')
    }
  }
  useEffect(() => { setCompactionExpanded(false); setAtBottom(true); setHandoff(false) }, [sessions.key, setAtBottom])

  const [openingAssistant, setOpeningAssistant] = useState(false)
  const assistant = bots.find(bot => bot.kind === 'bot' && (bot.id === BUTLER_ID || bot.canManageBots))
  const restoreButler = async () => {
    if (openingAssistant || !setMainView('chat')) return
    panel.close()
    setOpeningAssistant(true)
    try {
      const created = await ceteApi.saveBot({
        ...butlerProfile, avatarEmoji: t(butlerProfile.avatarEmoji), systemPrompt: BUTLER_SYSTEM_PROMPT[getLocale()],
      })
      await refreshAll(created.id)
      selectItem(created.id)
      requestAnimationFrame(() => textareaRef.current?.focus())
    } catch (err) {
      setBannerError(retainError(err))
    } finally {
      setOpeningAssistant(false)
    }
  }

  const wasSettings = useRef(false)
  useEffect(() => {
    if (wasSettings.current && mainView !== 'settings') void refreshStatusAndSkills()
    wasSettings.current = mainView === 'settings'
  }, [mainView, refreshStatusAndSkills])

  useEffect(() => { void refreshAll() }, [refreshAll])
  // Another provider or model in the desktop settings changes what every agent can use.
  useEffect(() => window.ceteDesktop.onSettings(() => void refreshAll()), [refreshAll])
  // There is no refresh button. Catch up whenever the reader comes back to the window.
  const loadLatest = useRef(loadMessages)
  loadLatest.current = loadMessages
  useEffect(() => {
    let last = Date.now()
    const resume = () => {
      if (document.hidden || Date.now() - last < 3000) return
      last = Date.now()
      void refreshAll()
      if (selectedIdRef.current) void loadLatest.current(selectedIdRef.current)
    }
    window.addEventListener('focus', resume)
    document.addEventListener('visibilitychange', resume)
    return () => {
      window.removeEventListener('focus', resume)
      document.removeEventListener('visibilitychange', resume)
    }
  }, [refreshAll])

  useLayoutEffect(() => cancelFollow, [sessions.key, botTab, cancelFollow])
  useLayoutEffect(() => {
    followHistory(sessions.key, scrollAnchor.current)
    scrollAnchor.current = null
  }, [sessions.key, messages.length, drafts, atBottom, botTab, expandedReplies, mainView, followHistory, scrollAnchor])

  // The handler reads current state without being registered again on every render.
  const runShortcut = useRef<(shortcut: Shortcut) => void>(() => {})
  runShortcut.current = shortcut => {
    if (shortcut === 'find') return sessions.setBrowser(!sessions.browser)
    if (shortcut === 'settings') return mainView === 'settings' ? closeSettings() : openSettings()
    if (shortcut === 'new') return selectedBot ? startSession(selectedId) : undefined
    const id = sidebarTargets(shell.current)[shortcut - 1]
    if (id) {
      selectItem(id)
      requestAnimationFrame(() => textareaRef.current?.focus())
    }
  }
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const shortcut = !event.defaultPrevented && !event.isComposing && shortcutFor(event)
      if (!shortcut || !shell.current) return
      const dialog = shell.current.querySelector('[role=dialog]:not([popover]), [role=alertdialog], dialog[open]')
      if (dialog && !(shortcut === 'find' && dialog.matches('.cete_session_search'))) return
      event.preventDefault()
      if (!event.repeat) runShortcut.current(shortcut)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const runCommand = useRef<(command: WindowCommand) => void>(() => {})
  runCommand.current = command => command === 'new' ? runShortcut.current('new') : openSettings()
  // A new session needs the agents, so commands wait for them.
  useEffect(() => loaded ? window.ceteDesktop.onCommand(command => runCommand.current(command)) : undefined, [loaded])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (lightboxUrl) {
          setLightboxUrl(null)
          return
        }
        if (mainView !== 'chat') {
          // Dialogs, open menus and half-typed fields use Escape first.
          const field = e.target instanceof HTMLElement && e.target.closest('input:not([type=checkbox], [type=radio]), textarea, select')
          if (e.defaultPrevented || field || shell.current?.querySelector('[role=dialog]:not([popover]), [role=alertdialog], dialog[open], [popover=auto]:popover-open')) return
          e.preventDefault()
          if (mainView === 'settings') return closeSettings()
          setMainView('chat')
          requestAnimationFrame(() => textareaRef.current?.focus())
          return
        }
        panel.close()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [lightboxUrl, mainView, setMainView, closeSettings, panel.close])

  useEffect(() => {
    if (taskFocus?.conversationId === selectedId && taskFocus.sessionId === sessionId)
      panel.select(selectedBot?.kind === 'room' ? 'flow' : 'tasks')
    else setTaskFocus(undefined)
  }, [taskFocus, selectedId, sessionId])
  useEffect(() => {
    if (!projectDrawerOpen && panel.section !== 'tasks') setTaskFocus(undefined)
  }, [projectDrawerOpen, panel.section])
  // The inspector belongs to the destination session. Keep split panels and the session we left intact.
  useLayoutEffect(() => {
    if (!chatFocus) return
    if (chatFocus.key !== sessions.key) setChatFocus(undefined)
    else if (covered) panel.close()
  }, [chatFocus, sessions.key])

  const insertMention = (name: string) => {
    setComposerText(t => `${t}${t && !/\s$/.test(t) ? ' ' : ''}@${name} `)
    setProjectDrawerOpen(false)
    textareaRef.current?.focus()
  }

  const handleSaveBot = async (payload: BotSavePayload) => {
    const saved = await ceteApi.saveBot(payload)
    await refreshAll(editorMode.permissions ? undefined : saved.id)
  }

  const saveAgent = async (payload: BotSavePayload) => {
    await ceteApi.saveBot(payload)
    await refreshAll()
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
      setBannerError(retainError(err))
    } finally {
      setClearingMessages(false)
    }
  }

  // ── Derived ──────────────────────────────────────────────────────────────
  const roomMembers = selectedBot?.kind === 'room'
    ? selectedBot.memberIds.map(id => botById.get(id)).filter((b): b is PublicBotRecord => Boolean(b))
    : []

  const agent = agentPage && botById.get(agentPage.id)
  const attention = useAttention([...runs.values()].filter(Boolean).length, () => {
    void refreshAll()
    void sessions.refreshAll()
  }, () => playChime('need'))
  const openAttention = (target: string, session?: string) => {
    if (selectItem(target)) sessions.choose(target, session ?? legacySessionId(target))
  }
  const openIssue = (issue: TaskIssue) => {
    openAttention(issue.conversationId, issue.sessionId)
    setTaskFocus({ ...issue })
  }
  const fillExample = sending || conversation.composerText.trim() || conversation.pendingAtts.length || conversation.uploading || selectedSkillIds.length
    ? undefined : (text: string, mode: Arrangement['mode'] = 'chat') => {
      setMainView('chat')
      setArrangement({ mode })
      setComposerText(text)
      requestAnimationFrame(() => textareaRef.current?.focus())
    }
  const starters: Starter[] = []
  if (selectedBot) {
    const [first, second] = roomMembers
    const kind = selectedBot.kind === 'room' ? 'room' : selectedBot.canManageBots ? 'butler' : selectedBot.mode
    for (const item of STARTER_PROMPTS[kind]) {
      if (item.files && first?.mode !== 'agent') continue
      const prefix = item.mode && item.mode !== 'chat' ? `@${first?.name} @${second?.name} ` : ''
      starters.push({ icon: item.icon, label: item.label,
        run: fillExample && (() => fillExample(prefix + t(item.prompt) + (item.paste ? '\n\n' : ''), item.mode)) })
    }
  }
  const disconnected = needsCredential || modelsUnavailable(status)
  const roomEmpty = selectedBot?.kind === 'room' && roomMembers.length < 2
  const showFolders = (sessions.active?.draft && !sessions.active.confirmedId) ||
    (emptyOriginal && !showWelcome && !disconnected && !roomEmpty && !archived)
  const connected = () => {
    setBannerError('')
    void refreshAll()
  }
  // Relay and recovery states need a separate banner. In a DM, progress lives in the turn itself.
  const showRibbon = Boolean(sending && run && (selectedBot?.kind !== 'bot' || relayQueue || run.waiting || run.recovering))
  // One place to stop, for agents and rooms alike.
  const inlineStop = Boolean(sending && run && !run.recovering)
  const primary = selectedBot ? sessionWorkspace(selectedBot, sessions.active).cwd : undefined
  const workspace = useWorkspaceLinks(mainView === 'chat' ? selectedId : '', sessionId,
    primary, messages.at(-1)?.id)
  const activity = useMemo(() => sessionActivity(attention, runs, botById),
    [attention.activity, attention.tasks, attention.approvals, runs, botById, getLocale()])
  const conversationTasks = useConversationTasks(
    mainView === 'chat' && selectedBot && !sessions.active?.draft && !sessions.unavailable ? selectedId : '',
    projectDrawerOpen || panel.section === 'tasks', sending, messages.at(-1)?.id, loadMessages, refreshAll, refreshPendingSuggestions,
    activity.byTask, sessionId,
  )
  const openTask = (taskId: string) => setTaskFocus({ conversationId: selectedId, sessionId, taskId })
  const trackCrew = (ids: string[]) => {
    const members = conversationTasks.page?.tasks.filter(task => ids.includes(task.id)) ?? []
    openTask(focusTask(members)?.id ?? ids[0]!)
  }
  useEffect(() => {
    if (studioRun) conversationTasks.refresh()
  }, [studioRun?.id, studioRun?.status, studioRun?.currentTaskId])
  const receivingDm = [...runs.values()].some(r => r?.consultations?.has(selectedId))
  // A plan or report starts at the top. Only a conversation follows its latest message.
  const readingStudio = studioRun && historyReady && !messages.length && !sending
  const consultations = useConsultations(
    mainView === 'chat' && selectedBot?.kind === 'bot' ? selectedBot.id : undefined, receivingDm,
  )
  const queuesBehindDm = (receivingDm || consultations.length > 0)
    && selectedBot?.mode === 'agent' && selectedBot.modelConfig?.source !== 'custom'
  const canRead = !covered && mainView === 'chat' && atBottom && historyReady && !historyError &&
    !editorMode.open && !wizard && !hostTools && !saveMemoryTarget && !saveSkillTarget &&
    !keyPrompt && !deleteTarget && !clearConfirmBot && !lightboxUrl && !(narrow && sidebarOpen)
  const unread = useReadReceipts(sessionId ?? selectedId, messages.at(-1)?.timestampMs ?? 0,
    canRead && !sessions.unavailable && !sessions.active?.draft && !sessions.browser && !handoff, scrollRef)
  const { issues, unseenFailures, hereApprovals, waitingCalls, waitingHere, botStateFor, sessionUnread, targetUnread } =
    attentionIndicators({ attention, runs, botById, selectedId, rows: sessions.sorted, showUnread: prefs.showUnread, unread })
  const needCount = attention.approvals.length + unseenFailures.length + issues.length
  const localApprovals = hereApprovals.filter(item => item.targetId === selectedId &&
    (item.sessionId ?? legacySessionId(item.targetId)) === sessions.key)
  const approval = localApprovals.find(item => item.id === chatFocus?.approvalId) ?? localApprovals[0] ?? hereApprovals[0]
  const skillLibrary = { skills, bots, onChanged: () => void refreshStatusAndSkills() }
  const hiddenUnread = !sidebarOpen && bots.some(bot => targetUnread(bot) || botStateFor(bot.id).need)

  return (
    <BotMentionProvider bots={bots} onSelectBot={selectItem}>
    <div className="cete_shell" {...prefs.attributes} ref={shell} data-page={mainView} data-sidebar={sidebarOpen} data-narrow={narrow}
      onKeyDownCapture={event => {
        if (event.key === 'Escape' && CSS.supports('selector(select:open)') && event.target instanceof Element &&
          event.target.closest('select:open')) event.stopPropagation()
      }}>
      {narrow && sidebarOpen ? <div className="cete_scrim" onClick={() => setSidebarOpen(false)} /> : null}
      {/* ── Sidebar ── */}
      <WorkspaceNav
          canStart={Boolean(selectedBot)} onStart={() => startSession(selectedId)} onFind={() => sessions.setBrowser(true)}
          onMarket={() => setWizard('mine')}
          mainView={mainView} setMainView={view => {
            if (view === 'tasks') {
              if (needCount) taskView.current.tab = 'inbox'
              else if (!taskView.current.expanded) taskView.current.tab = 'tasks'
            }
            if (view === 'plugins') return void openPlugins()
            openPage(view)
          }}
          needCount={needCount}>
        {(navigation, customize) => <ConversationSidebar sessions={sessions} titleFor={titleFor} openSession={openSession}
          activity={activity.sessions} openActivity={(row, item) => {
            if (!selectItem(row.targetId)) return
            sessions.choose(row.targetId, row.id)
            if (item.taskId && !item.approvalId) {
              setTaskFocus({ conversationId: row.targetId, sessionId: row.legacy ? undefined : row.id, taskId: item.taskId })
            } else setChatFocus({ key: row.id, approvalId: item.approvalId })
          }}
          startSession={(target, source) => startSession(target, undefined, source)} chatting={mainView === 'chat'} selectedId={selectedId} bots={bots}
          targetUnread={targetUnread} sessionUnread={sessionUnread} viewer={viewer}
          statusWarning={disconnected ? t("API key needed") : undefined}
          onCollapseSidebar={() => setSidebarOpen(false)} onCustomize={customize}
          onUsage={() => openSettings('usage')} onGuide={() => openPage('guide')}
          botStateFor={botStateFor} selectItem={selectItem} setEditorMode={setEditorMode} requestDelete={setDeleteTarget}
          openSettings={() => openSettings()}>
          {navigation}
        </ConversationSidebar>}
      </WorkspaceNav>

      {!narrow && <SidebarResize split={!!panel.section} />}

      {/* ── Main ── */}
      <SidePanel root={workspace?.root ?? primary} target={selectedId} sessionId={sessions.workspaceId} panel={panel}
        prepare={sessions.prepareWorkspace && <div className="cete_hero">
          <div className="cete_hero_desc">{primary || t("Managed workspace")}</div>
          <button type="button" className="cete_btn" disabled={sessions.pending || sessions.missingFolder || sessions.switching}
            onClick={() => void sessions.prepareWorkspace?.().catch(e => setBannerError(retainError(e)))}>{t("Start session in this folder")}</button>
        </div>}
        counts={{ activity: activeTeamActivity?.total }}
        content={selectedBot && <>
          {roomView && <div className="cete_inspector_content" hidden={!isRoomView(panel.section)}><ProjectDrawer sessionId={sessions.workspaceId} bound={!!(sessions.active?.project || sessions.active?.workspace)}
            session={sessions.active} onConfigureSession={sessions.configure}
            key={sessions.key}
            focus={taskFocus}
            onJump={task => {
              setProjectDrawerOpen(false)
              sessions.choose(selectedId, task.sessionId ?? legacySessionId(selectedId))
              startJump({ id: task.id, taskId: task.id, sessionId: task.sessionId, fromBotId: task.ownerId, conversationId: selectedId,
                createdAtMs: task.createdAtMs, kind: 'task_completed', fromResults: true })
            }}
            taskState={conversationTasks}
            room={selectedBot}
            members={roomMembers}
            onSaved={updateBot}
            onEditRoom={() => setEditorMode({ open: true, target: selectedBot, openModel: true })}
            onEditMemory={() => setEditorMode({ open: true, target: selectedBot, memory: true })}
            onEditMemberPermissions={member => setEditorMode({ open: true, target: member, permissions: true })}
            onMention={name => { if (covered) panel.close(); insertMention(name) }}
            onOpenBot={id => selectItem(id)}
            tab={roomView} setTab={panel.select}
          /></div>}
          {panel.section && panel.section !== 'list' && !isRoomView(panel.section) && <InspectorBody workspace={workspace} waitingCalls={waitingCalls} key={sessions.key} section={panel.section} sessions={sessions} conversation={conversation} side={side}
              target={selectedId} tasks={conversationTasks} stop={attention.stopCommand} bot={selectedBot} focusTask={taskFocus?.taskId}
              edit={() => setEditorMode({ open: true, target: selectedBot, workspace: true })}>
              <TeamActivity activityLoading={activityLoading} activityError={activityError}
                selectItem={(id: string, sid?: string) => { selectItem(id); sessions.choose(id, sid ?? legacySessionId(id)) }} teammateLink={teammateLink} loadTeamActivity={loadTeamActivity}
                activeTeamActivity={activeTeamActivity} bot={selectedBot} />
            </InspectorBody>}
        </>} >
      <section className="cete_main">
        <PageChrome value={{ sidebarOpen, hasUnread: hiddenUnread, openSidebar: () => setSidebarOpen(true) }}>
        {mainView === 'chat' && <ConversationHeader archived={archived} hasUnread={hiddenUnread} sidebarOpen={sidebarOpen} panelOpen={!!panel.section}
          setSidebarOpen={setSidebarOpen}
          openFiles={() => panel.select('files')}
          onCompact={canCompact ? () => void compactEarlier() : undefined} compacting={compactingKey === sessions.key} selectedName={selectedName}
          roomMembers={roomMembers} selectedBot={selectedBot}
          sessions={sessions}
          sessionTitle={sessions.active ? titleFor(sessions.active) : ''}
          onNewSession={() => startSession(selectedId)}
          onHandoff={() => setHandoff(true)}
          activityCount={activeTeamActivity?.total ?? 0}
          onToggleActivity={panel.toggle}
          botStateFor={botStateFor} setEditorMode={setEditorMode}
          handleClearMessages={handleClearMessages}
          conversation={conversation} />}

        {mainView === 'guide' ? (
          <Guide bot={selectedBot} members={roomMembers} fill={fillExample}
            room={bots.find(bot => bot.kind === 'room' && bot.memberIds.length >= 2)} selectRoom={selectItem} actions={{
            team: () => setWizard('team'),
            workspace: () => setEditorMode({ open: true, target: selectedBot, workspace: true }),
            tasks: () => openTasks({ tab: 'tasks' }),
            memory: () => openPage('memory'),
            skills: () => openPlugins('skills'),
            schedule: () => openTasks({ tab: 'schedules' }),
            host: () => setHostTools(true),
          }} />
        ) : mainView === 'settings' ? (
          <ConfigPage key={settingsSection ?? 'default'} form={configForm} section={settingsSection} onBack={closeSettings}
            workbench={{
              bots,
              sessions: new Map(sessions.sorted.map(row => [row.id, { title: titleFor(row), open: () => openSession(row) }])),
              imports: { targets: new Map(bots.filter(bot => bot.kind === 'bot').map(bot => [bot.id, displayRosterName(bot)])),
                initial: selectedId, open: openHistory, refresh: sessions.refresh },
              plugins: skillLibrary,
            }} />
        ) : mainView === 'agent' && agent && agentPage ? (
          <BotEditorModal key={agent.id + ':' + agentPage.revision}
            page={{
              tab: agentPage.tab, setTab: tab => setAgentPage({ ...agentPage, tab }), closeGuard: agentCloseGuard,
              onReset: () => setAgentPage(previous => previous && { ...previous, revision: previous.revision + 1 }),
              onBack: () => setMainView(agentPage.from), onMessage: () => selectItem(agent.id),
              overview: <AgentOverview key={agent.id} bot={agent} bots={bots} live={botStateFor(agent.id)} decide={attention.decide}
                approvals={attention.approvals.filter(item => item.botId === agent.id)}
                failures={unseenFailures.filter(item => item.targetId === agent.id)}
                sessions={sessions.sorted.filter(row => !row.draft && row.archivedAtMs === undefined)}
                titleFor={titleFor} openSession={openSession} openConversation={openAttention}
                setTab={tab => setAgentPage({ ...agentPage, tab })} />,
              schedule: <ScheduleEditor bots={bots} skills={skills} only={agent.id} onSelect={openAttention} />,
            }}
            onMemoryResolved={() => {
              setMemoryRevision(n => n + 1)
              void refreshPendingSuggestions(selectedIdRef.current)
              void refreshStatusAndSkills()
            }}
            initial={agent} allBots={bots} skills={skills} models={status?.models ?? []} defaultSelection={status?.defaultSelection ?? null}
            onSave={saveAgent} onDelete={setDeleteTarget} onClose={() => setMainView('chat')} />
        ) : mainView === 'memory' ? (
          <MemoryCenter
            closeGuard={memoryCloseGuard}
            onOpenConversation={selectItem}
            onOpenSource={memory => {
              const target = memory.sourceConversationId
              if (!target || !memory.sourceMessageId || !selectItem(target)) return
              sessions.choose(target, memory.sourceSessionId ?? legacySessionId(target))
              startMessage(target, memory.sourceSessionId, memory.sourceMessageId)
            }}
            bots={bots}
            conversation={selectedBot}
            onSettings={() => openSettings('memory')}
            revision={memoryRevision}
            onEditBot={bot => setEditorMode({ open: true, target: bot, memory: true })}
            onChanged={() => {
              void refreshStatusAndSkills()
              void refreshPendingSuggestions(selectedIdRef.current)
            }}
          />
        ) : mainView === 'plugins' ? (
          <PluginPage key={pluginTab.revision} tab={pluginTab.tab} {...skillLibrary} />
        ) : mainView === 'tasks' ? (
          <TasksInboxPanel
            bots={bots}
            view={taskView}
            approvals={attention.approvals} failures={unseenFailures} issues={issues} decide={attention.decide} openAttention={openAttention}
            openIssue={openIssue} refreshAttention={attention.refresh}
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
            schedules={<ScheduleEditor bots={bots} skills={skills} onSelect={openHistory} />}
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

        {selectedBot?.kind === 'room' && !sessions.active?.draft && !sessions.unavailable &&
          <StudioProgress key={sessions.key} conversationId={selectedBot.id} sessionId={sessionId} archived={archived} onRun={setStudio} />}

        {selectedBot && run && showRibbon ? (
          <RelayRibbon queue={relayQueue} waitingHere={waitingHere}
            run={!relayQueue && waitingHere(run.speakerId) ? { ...run, phase: 'waiting', label: t("Needs your approval") } : run}
            bots={botById} stopping={stopping} />
        ) : null}

        <div className="cete_notices">
        {jump && jumpMissing && (
          <Notice onClose={() => setJump(undefined)} actions={!jump.messageId && <button type="button" className="cete_btn cete_btn_sm" onClick={() => {
              if (jump.fromResults) {
                setJump(undefined)
                setTaskFocus(undefined)
                setProjectDrawerOpen(true)
                return
              }
              taskView.current.expanded = jump.id
              setJump(undefined)
              setMainView('tasks')
            }}>{jump.fromResults ? t("Results") : t("Back to notifications")}</button>}>
            {jump.messageId ? t("The original message was deleted or isn’t in this session. The memory is still saved.") : jump.fromResults ? t("Message unavailable. The result is still in the side panel.") : t("Original message unavailable. You can still read the notification in Tasks.")}
          </Notice>
        )}
        <DamageNotice files={status?.damaged} onRestore={() => openSettings('data')} />
        {(bannerError || globalError) && <Notice tone="error" onClose={() => { if (bannerError) setBannerError(''); else setGlobalError('') }}>
          {displayError(bannerError || globalError)}
        </Notice>}
        </div>

        <div
          className="cete_scroll"
          key={readingStudio ? studioRun.id : 'messages'}
          ref={readingStudio ? undefined : attachScroller}
          onScroll={readingStudio ? undefined : handleScroll}
        >
          <div className="cete_thread">
            {studioRun && historyReady && <StudioReport key={studioRun.id} bots={botById} run={studioRun} compact={!readingStudio}
              openTask={openTask} />}
            {!loaded ? (
              <div className="cete_hero"><DivingIndicator label={t("Loading…")} /></div>
            ) : !selectedBot ? (
              <div className="cete_hero">
                <WelcomeTide><BotAvatar preset="pod" seed="pod" letter="C" size={72} animate /></WelcomeTide>
                <div className="cete_hero_title">{t("Welcome to Cete")} </div>
                <div className="cete_hero_desc">{t("Pick an agent in Crew Dock, or add a team template.")}</div>
                <button type="button" className="cete_btn cete_btn_primary" onClick={() => setWizard('single')}>
                  <Icon name="fish" size={16} /> {t("Open Crew Dock")}
                </button>
              </div>
            ) : sessions.unavailable ? (
              <div className="cete_hero">
                {sessions.error ? t("Unable to load sessions") : t("Session unavailable")}
                <button type="button" className="cete_btn" onClick={() => sessions.setBrowser(true)}>{t("Switch session")}</button>
              </div>
            ) : !historyReady && messages.length === 0 ? (
              <div className="cete_hero">
                {historyError ? (
                  <><div role="alert">{displayError(historyError)}</div><button type="button" className="cete_btn" onClick={() => void loadMessages(selectedId)}>{t("Retry loading session")}</button></>
                ) : <DivingIndicator label={t("Loading session…")} />}
              </div>
            ) : messages.length === 0 && !sending ? studioRun ? null : (
              <div className="cete_hero">
                {showFolders ? <div className="cete_session_heading">{avatarFor(selectedBot, 40)}{selectedName}</div> : <>
                  <WelcomeTide calm={!showWelcome}>{avatarFor(selectedBot, 72, botStateFor(selectedBot.id).state, showWelcome)}</WelcomeTide>
                  <div className="cete_hero_title">{!showWelcome ? selectedName : disconnected ? t("Welcome to Cete") : t("What would you like to do today?")}</div>
                </>}
                {!disconnected && sessions.active?.draft && <div className="cete_session_modes">
                  <Tabs kind="choice" label={t("Session mode")} value={sessions.active.contextMode ?? 'standard'} onChange={sessions.setMode}
                    disabled={sessions.pending || Boolean(sessions.active.confirmedId)}
                    items={[{ id: 'standard', label: t("Standard") }, { id: 'clean', label: t("Clean context") }]} />
                  <small>{sessions.active.contextMode === 'clean'
                    ? t("Start without past messages or long-term memory. The working directory is still shared.") : t("Start without past messages. Permitted long-term memories remain available.")}</small>
                </div>}
                {!disconnected && !sessions.active?.draft && <div className="cete_hero_desc">
                  {showWelcome ? t("Tell me your goal or pick a task to start.") : selectedDescription || (selectedBot.kind === 'room'
                    ? t("Tell the team your goal or click a member to mention them.")
                    : (selectedBot.mode === 'agent' ? t("Agents use files and tools within their permissions. Change them under Files and access on the agent page.") : t("Chat can review material and make suggestions. Choose Agent when files need editing.")))}
                </div>}
                {!disconnected && selectedBot.kind === 'room' && roomMembers.length > 0 ? (
                  <div className="cete_hero_members">
                    {roomMembers.map(m => {
                      const memberName = displayRosterName(m)
                      const memberDesc = displayBotDescription(m)
                      return (
                      <div key={m.id} className="cete_hero_member_card">
                        <button type="button" className="cete_hero_member_btn" title={memberDesc || t("Mention @{name}", { name: memberName })} onClick={() => insertMention(m.name)}>
                          {avatarFor(m, 20)}
                          <span>{memberName}</span>
                          {m.mode === 'agent' && <span className="cete_hero_member_role" title={t("Agent mode · Can call tools")}><Icon name="terminal" size={11} /></span>}
                        </button>
                        <button type="button" className="cete_hero_dm_btn" title={t("Message {name}", { name: memberName })} onClick={() => selectItem(m.id)}>
                          <Icon name="mail" size={12} />
                        </button>
                      </div>
                      )
                    })}
                  </div>
                ) : null}
                {showFolders && <SessionFolders key={sessions.key} bot={selectedBot} sessions={sessions} />}
                {disconnected && <ConnectModel onConnected={connected} onMore={() => openSettings('models')} />}
                {roomEmpty && (
                  <button type="button" className="cete_btn" onClick={() => setEditorMode({ open: true, target: selectedBot })}>
                    <Icon name="plus" size={14} />{t("Invite members")}
                  </button>
                )}
              </div>
            ) : (
              <MessageList onTrackCrew={trackCrew} onOpenReport={panel.openReport} onBranch={setHandoff} workspace={workspace} key={sessions.key} archived={archived} clean={sessions.active?.contextMode === 'clean'} planning={sessions.active?.planMode === true} onStartPlan={() => void startPlan()} onMention={insertMention} expandedReplies={expandedReplies} compactionExpanded={compactionExpanded}
                waitingCalls={waitingCalls} waitingHere={waitingHere} onConfigure={() => openSettings('models')}
                setProjectDrawerOpen={setProjectDrawerOpen}
                setCompactionExpanded={setCompactionExpanded} selectedId={selectedId} bots={bots}
                selectedBot={selectedBot} skills={skills} botById={botById} selectItem={selectItem}
                setEditorMode={setEditorMode}
                onResolved={() => { void refreshPendingSuggestions(selectedId); void refreshStatusAndSkills() }}
                refreshAll={refreshAll} teammateLink={teammateLink}
                savedSources={savedSources} indexedSource={indexedSource} pendingSuggestions={pendingSuggestions} setSaveSkillTarget={setSaveSkillTarget}
                setSaveMemoryTarget={setSaveMemoryTarget} setLightboxUrl={setLightboxUrl}
                onOpenMessage={(id, at) => startMessage(selectedId, sessionId, id, at)}
                openMemory={() => setMainView('memory')} openSkills={() => openPlugins('skills')} textareaRef={textareaRef} conversation={conversation} />
            )}
          </div>
        </div>

        {!atBottom && (messages.length > 0 || drafts.length > 0) ? (
          <div className="cete_jump_anchor">
            <button type="button" className="cete_jump" onClick={scrollToBottom} title={t("Back to bottom")}>
              <Icon name="arrowDown" size={15} />
              {selectedBot && sessions.active && sessionUnread(sessions.active) > 0 && <span>{t("New messages")}</span>}
            </button>
          </div>
        ) : null}

        {archived && sessions.active ? (
          <div className="cete_archived_notice">{t("Archived")}
            <button type="button" className="cete_btn" onClick={() => void sessions.save(sessions.active!, 'restore').catch(err => setBannerError(retainError(err)))}>{t("Restore session")}</button>
          </div>
        ) : selectedBot && !sessions.unavailable ? (
          <div className="cete_composer_wrap">
            {loaded && historyReady && messages.length === 0 && !studioRun && !sending && !roomEmpty && !disconnected && <div className="cete_starters">
              {showWelcome ? <TaskWelcome more={starters} sessions={sessions}
                begin={async (id, text, review, projectSession) => {
                  await refreshAll()
                  if (selectedIdRef.current !== selectedId || !selectItem(id)) return
                  if (projectSession) sessions.choose(id, projectSession)
                  const key = projectSession ?? sessions.start(id)
                  conversation.setTextForId(key, text)
                  if (review) arrangeFor(key, { mode: 'review', limit: 1 })
                  requestAnimationFrame(() => textareaRef.current?.focus())
                }} /> : <StarterList key={selectedBot.id} items={starters} />}
            </div>}
            {memoryNotice && <Notice tone="success" onClose={() => setMemoryNotice('')}
              actions={<button type="button" className="cete_btn cete_btn_sm" onClick={() => {
                setMemoryNotice('')
                openPage('memory')
              }}>{t("Manage memory")}</button>}>{memoryNotice}</Notice>}
            {approval && <ApprovalCard key={approval.id} item={approval} bot={botById.get(approval.botId)}
              more={hereApprovals.length - 1} decide={attention.decide}
              here={localApprovals.includes(approval)}
              onOpen={() => openAttention(approval.targetId, approval.sessionId)} />}
            {!sending && queuesBehindDm ? (
              <div className="cete_waiting" role="status">
                <MemberLabel template={t("{name} is working in a room; DMs here can reply in parallel.")}>
                  <BotInlineChip bot={selectedBot} compact onSelect={selectItem} />
                </MemberLabel>
              </div>
            ) : null}
            <BackgroundTasks
              key={sessions.key}
              tracking={panel.section === 'flow'}
              onTrack={selectedBot?.kind === 'room' ? openTask : undefined}
              state={conversationTasks}
              onError={setBannerError}
              onOpen={() => {
                openTasks({ tab: 'tasks', filter: 'active' })
              }}
            />
            <RunningCommands commands={attention.commands.filter(item => item.targetId === selectedId &&
              (item.sessionId ?? legacySessionId(selectedId)) === (sessionId ?? legacySessionId(selectedId)))} stop={attention.stopCommand} />
            <DeliveryQueue bots={botById} conversation={conversation} />
            <fieldset className="cete_compose_scope" disabled={sessions.pending || sessionState.switching}>
            <MessageComposer sessions={sessions} key={sessions.key} modelStatus={status} needsCredential={needsCredential} onConfigure={() => openSettings('models')} sessionId={sessionId} onComposingChange={sessions.onComposingChange}
              onBotSaved={updateBot} onProjectMoved={() => { void refreshAll(); void sessions.refreshAll() }}
              onMissingKey={() => setKeyPrompt(sessions.key)}
              resume={resumeSend === sessions.key} onResumed={() => setResumeSend('')}
              onEditAccess={() => setEditorMode({ open: true, target: selectedBot, workspace: true })}
              onEditModel={() => setEditorMode({ open: true, openModel: true, target: selectedBot })} inlineStop={inlineStop} arrangement={arrangement} setArrangement={setArrangement} selectedName={selectedName} selectedId={selectedId}
              onCompact={canCompact ? () => void compactEarlier() : undefined} compacting={compactingKey === sessions.key} onUsage={() => openSettings('usage')}
              bots={bots} roomMembers={roomMembers} selectedBot={selectedBot} skills={skills}
              selectedSkillIds={selectedSkillIds} setSelectedSkillIds={setSelectedSkillIds}
              textareaRef={textareaRef} selectedIdRef={selectedIdRef} conversation={conversation} />
            </fieldset>
          </div>
        ) : null}
        </div>
        </div>
        )}
        </PageChrome>
      </section>
      </SidePanel>

      {sessions.operation && <SessionOperation key={sessions.operation.row.id + sessions.operation.kind}
        sessions={sessions} open={openSession} error={setBannerError} />}
      {sessions.browser && <SessionBrowser sessions={sessions} titleFor={titleFor} bots={bots} targetId={selectedId} initialScope={sessions.browserScope} choose={openSession}
        order={sidebarTargets(shell.current)} open={id => { sessions.setBrowser(false); selectItem(id) }}
        onHistorySelect={openHistory} />}
      {handoff && <SessionHandoff branchId={typeof handoff === 'string' ? handoff : undefined} key={sessions.key} sessions={sessions} bots={bots} targetId={selectedId} messages={messages} close={() => setHandoff(false)} start={startSession} />}

      {saveMemoryTarget && selectedBot ? (
        <SaveMemoryModal sessionScoped={sessionScoped} sourceSessionId={sessionId} folder={sessions.active?.contextMode === 'clean' ? undefined : (sessions.active?.project ?? selectedBot).cwd}
          initialContent={saveMemoryTarget.text}
          conversation={selectedBot}
          sourceMessageId={saveMemoryTarget.messageId}
          bots={bots}
          onClose={() => setSaveMemoryTarget(null)}
          onSaved={name => {
            setMemoryNotice(t("Saved to {name}", { name }))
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

      {hostTools && <HostToolsDialog current={selectedBot} onClose={() => setHostTools(false)} />}

      {wizard && <ButlerWizard initialMode={wizard} disconnected={disconnected} bots={bots} botStateFor={botStateFor}
        onOpenAgent={id => { setWizard(null); openAgent(id) }} onClose={() => setWizard(null)}
        onBlank={kind => { setWizard(null); setEditorMode({ open: true, target: null, defaultKind: kind }) }}
        onButler={loaded && !assistant ? () => { setWizard(null); void restoreButler() } : undefined}
        onCreated={async (id, example) => {
          setWizard(null)
          await refreshAll(id)
          if (example) startSession(id, example)
          else selectItem(id)
        }} />}
      {editorMode.open ? (
        <BotEditorModal
          openModel={editorMode.openModel} openPermissions={editorMode.permissions} openWorkspace={editorMode.workspace}
          openMemory={editorMode.memory}
          onMemoryResolved={() => {
            setMemoryRevision(n => n + 1)
            void refreshPendingSuggestions(selectedIdRef.current)
            void refreshStatusAndSkills()
          }}
          roomSessions={editorMode.target?.kind === 'room' && editorMode.target.id === selectedId ? sessions : undefined}
          initial={editorMode.target}
          defaultKind={editorMode.defaultKind}
          allBots={bots}
          skills={skills}
          models={status?.models ?? []}
          defaultSelection={status?.defaultSelection ?? null}
          onSave={handleSaveBot}
          onDelete={setDeleteTarget}
          onClose={() => setEditorMode({ open: false })}
        />
      ) : null}

      <TooltipLayer containerRef={shell} />
      <HostQuestion />

      {keyPrompt && needsCredential && <ConnectDialog
        onConnected={() => { connected(); setResumeSend(keyPrompt); setKeyPrompt('') }}
        onMore={() => { setKeyPrompt(''); openSettings('models') }}
        onClose={() => { setKeyPrompt(''); textareaRef.current?.focus() }} />}

      {deleteTarget && <DeleteBotDialog target={deleteTarget} onCancel={() => setDeleteTarget(undefined)}
        onDeleted={() => {
          const sessions = sessionState.catalog.get(deleteTarget.id) ?? []
          panel.forget([legacySessionId(deleteTarget.id), ...sessions.map(row => row.id)], deleteTarget.kind === 'room')
          setDeleteTarget(undefined)
          if (editorMode.target?.id === deleteTarget.id) setEditorMode({ open: false })
          if (mainView === 'agent' && agent?.id === deleteTarget.id) setMainView('chat')
          void refreshAll()
        }} />}

      {clearConfirmBot ? (
        <ConfirmDialog
          title={t("Clear session")}
          message={t("Clear messages in “{title}” with {name}? Other sessions stay unchanged. This cannot be undone.", {
            title: sessions.active ? titleFor(sessions.active) : t("Original session"), name: displayRosterName(clearConfirmBot),
          })}
          confirmLabel={t("Clear")}
          busy={clearingMessages}
          onConfirm={() => void confirmClearMessages()}
          onCancel={() => setClearConfirmBot(null)}
        />
      ) : null}

      {lightboxUrl ? (
        <Dialog className="cete_lightbox_dialog" label={t("Preview image")} onClose={() => setLightboxUrl(null)}>
          <div className="cete_lightbox_body" onClick={() => setLightboxUrl(null)}>
            <button type="button" className="cete_icon_btn cete_lightbox_close" aria-label={t("Close")} title={t("Close")} onClick={() => setLightboxUrl(null)}>
              <Icon name="close" size={18} />
            </button>
            <img src={lightboxUrl} alt={t("Preview image")} className="cete_lightbox_img" />
          </div>
        </Dialog>
      ) : null}
    </div>
    </BotMentionProvider>
  )
}
