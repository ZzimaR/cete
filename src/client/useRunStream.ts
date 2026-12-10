import { useRef, type RefObject } from 'react'
import type { CeteStreamEvent, MessageRecord, PublicBotRecord, ToolStep } from '../shared/types.ts'
import type { AvatarState } from './avatars.tsx'
import { ceteApi } from './api.ts'
import { useConversationState, useConversationDraft, useConversationHistory } from './conversation.ts'

export interface StreamingDraft {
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

export interface QueuedMessage {
  id: string
  text: string
  attachmentIds: string[]
  fileNames: string[]
  explicitSkillIds?: string[]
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

const EMPTY_QUEUE: QueuedMessage[] = []

function appendUniqueMessage(prev: MessageRecord[], next: MessageRecord): MessageRecord[] {
  const idx = prev.findIndex(m => m.id === next.id)
  if (idx >= 0) {
    const copy = [...prev]
    copy[idx] = next
    return copy
  }
  return [...prev, next]
}

export function useRunStream(
  selectedId: string,
  selectedBot: PublicBotRecord | null,
  scrollRef: RefObject<HTMLDivElement | null>,
  setAtBottom: (value: boolean) => void,
  visible: boolean,
  onFinish: (target: PublicBotRecord) => Promise<void>,
) {
  const [sending, , , setSendingForId] = useConversationState(selectedId, false)
  const activeRequests = useRef(new Map<string, {
    controller: AbortController
    runId?: string
    autoDrainAfterAbort?: boolean
    userStopped?: boolean
    stopFallbackTimer?: ReturnType<typeof setTimeout>
  }>())
  const [run, , runs, setRunForId] = useConversationState<RunState | null>(selectedId, null)
  const [relayQueue, , , setRelayQueueForId] = useConversationState<RelayQueueState | null>(selectedId, null)
  const [draft, , , setDraftForId] = useConversationState<StreamingDraft | null>(selectedId, null)
  const [bannerError, setBannerError, , setBannerErrorForId] = useConversationState(selectedId, '')
  const [queuedMessages, , , setQueuedForId] = useConversationState<QueuedMessage[]>(selectedId, EMPTY_QUEUE)
  const queuesRef = useRef(new Map<string, QueuedMessage[]>())

  const { messages, setMessages, compaction, setCompaction, historyReady, historyError, hasEarlier, loadingEarlier, scrollAnchor,
    loadMessages, resetHistory, setHistoryRefresh } = useConversationHistory(selectedId, scrollRef, setAtBottom, visible && !sending)
  const { composerText, setComposerText, pendingAtts, setPendingAtts, uploading, uploadFiles, uploadTargets }
    = useConversationDraft(selectedId, activeRequests, setBannerError)

  const syncQueue = (targetId: string, next: QueuedMessage[]) => {
    if (next.length === 0) queuesRef.current.delete(targetId)
    else queuesRef.current.set(targetId, next)
    setQueuedForId(targetId, next.length === 0 ? EMPTY_QUEUE : next)
  }

  const removeQueuedMessage = (id: string) => {
    const current = queuesRef.current.get(selectedId) ?? []
    syncQueue(selectedId, current.filter(item => item.id !== id))
  }

  const updateQueuedMessage = (id: string, text: string) => {
    const trimmed = text.trim()
    const current = queuesRef.current.get(selectedId) ?? []
    const target = current.find(item => item.id === id)
    if (!target) return
    if (!trimmed && target.attachmentIds.length === 0) return
    syncQueue(selectedId, current.map(item => item.id === id ? { ...item, text: trimmed } : item))
  }

  const handleStop = (autoDrainAfterAbort = false) => {
    const request = activeRequests.current.get(selectedId)
    if (!request) return
    request.autoDrainAfterAbort = autoDrainAfterAbort
    // Second stop click or stopping before run-start arrived: force-close SSE immediately
    if (request.userStopped || !request.runId) {
      if (request.stopFallbackTimer) {
        clearTimeout(request.stopFallbackTimer)
        request.stopFallbackTimer = undefined
      }
      request.userStopped = true
      request.controller.abort()
      return
    }
    request.userStopped = true
    setRunForId(selectedId, prev => prev ? { ...prev, label: '正在中止…' } : prev)
    // Keep SSE open briefly so the backend's `bot-error` (status: 'aborted') arrives immediately
    // instead of cutting off the stream and racing against the 15s history poll.
    void ceteApi.cancelRun(request.runId).catch(() => {
      request.controller.abort()
    })
    request.stopFallbackTimer = setTimeout(() => {
      request.controller.abort()
    }, 4000)
  }

  const executeRun = async (
    target: PublicBotRecord,
    text: string,
    attIds: string[],
    submittedText?: string,
    resumeFromMessageId?: string,
    explicitSkillIds?: string[],
    asyncDispatch?: boolean,
  ) => {
    const targetId = target.id
    setSendingForId(targetId, true)
    setBannerErrorForId(targetId, '')
    setDraftForId(targetId, null)
    setRelayQueueForId(targetId, null)
    setAtBottom(true)
    if (resumeFromMessageId) {
      setMessages(prev => prev.filter(m => m.id !== resumeFromMessageId))
    }
    setRunForId(targetId, { targetId, speakerId: targetId, phase: 'thinking', label: resumeFromMessageId ? '断点续跑中…' : '准备中…' })

    const request: {
      controller: AbortController
      runId?: string
      autoDrainAfterAbort?: boolean
      userStopped?: boolean
      stopFallbackTimer?: ReturnType<typeof setTimeout>
    } = {
      controller: new AbortController(),
    }
    activeRequests.current.set(targetId, request)

    let wasAbortedByUser = false
    try {
      await ceteApi.sendStream(
        {
          botId: targetId,
          text,
          attachmentIds: attIds,
          ...(explicitSkillIds && explicitSkillIds.length > 0 ? { explicitSkillIds } : {}),
          ...(asyncDispatch ? { asyncDispatch: true } : {}),
          ...(resumeFromMessageId ? { resumeFromMessageId } : {}),
        },
        (ev: CeteStreamEvent) => {
          if (ev.type === 'run-start') {
            request.runId = ev.runId
            if (submittedText !== undefined) {
              setComposerText(previous => previous === submittedText ? '' : previous)
              setPendingAtts(previous => previous.filter(att => !attIds.includes(att.id)))
            }
            setMessages(prev => appendUniqueMessage(prev, ev.userMessage))
          } else if (ev.type === 'queue-update') {
            setRelayQueueForId(targetId, {
              currentBotId: ev.currentBotId,
              queuedBotIds: ev.queuedBotIds,
              turnIndex: ev.turnIndex,
              maxTurns: ev.maxTurns,
            })
          } else if (ev.type === 'bot-start') {
            setDraftForId(targetId, {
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
            setRunForId(targetId, { targetId, speakerId: ev.botId, phase: 'thinking', label: ev.replyToBotName ? `回应 @${ev.replyToBotName}…` : '正在下潜…' })
          } else if (ev.type === 'reasoning-delta') {
            setDraftForId(targetId, prev => prev ? { ...prev, reasoning: prev.reasoning + ev.delta, reasoningStartedAt: prev.reasoningStartedAt ?? Date.now() } : prev)
            setRunForId(targetId, prev => prev && prev.label !== '深度思考中…' ? { ...prev, phase: 'thinking', label: '深度思考中…' } : prev)
          } else if (ev.type === 'text-delta') {
            setDraftForId(targetId, prev => prev ? { ...prev, text: prev.text + ev.delta, textStartedAt: prev.textStartedAt ?? Date.now() } : prev)
            setRunForId(targetId, prev => prev && prev.label !== '正在回复…' ? { ...prev, phase: 'working', label: '正在回复…' } : prev)
          } else if (ev.type === 'tool-call') {
            setDraftForId(targetId, prev => prev ? { ...prev, steps: [...prev.steps, ev.step] } : prev)
            setRunForId(targetId, prev => prev ? { ...prev, phase: 'working', label: ev.step.name === 'cete_dm' ? '私信同事中…' : `调用 ${ev.step.name}` } : prev)
          } else if (ev.type === 'tool-result') {
            setDraftForId(targetId, prev => prev ? { ...prev, steps: prev.steps.map(s => s.callId === ev.step.callId ? ev.step : s) } : prev)
            setRunForId(targetId, prev => prev ? { ...prev, phase: 'thinking', label: '整理结果…' } : prev)
          } else if (ev.type === 'bot-pass') {
            setDraftForId(targetId, null)
            setRunForId(targetId, prev => prev ? { ...prev, phase: 'thinking', label: `${ev.botName} 无补充，跳过…` } : prev)
          } else if (ev.type === 'bot-done') {
            setDraftForId(targetId, null)
            setMessages(prev => appendUniqueMessage(prev, ev.message))
          } else if (ev.type === 'bot-error') {
            setDraftForId(targetId, null)
            if (ev.message) {
              setMessages(prev => appendUniqueMessage(prev, ev.message!))
            }
          } else if (ev.type === 'run-error') {
            setDraftForId(targetId, null)
            setRelayQueueForId(targetId, null)
            if (!request.userStopped) {
              setBannerErrorForId(targetId, request.runId ? ev.error : `发送未确认，请先检查对话记录。 ${ev.error}`)
            }
          } else if (ev.type === 'run-done') {
            setDraftForId(targetId, null)
            setRelayQueueForId(targetId, null)
          }
        },
        request.controller.signal,
      )
      if (request.userStopped) {
        wasAbortedByUser = true
      } else if (!request.runId) {
        setBannerErrorForId(targetId, previous => previous || '发送未确认，请先检查对话记录。')
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      if (request.controller.signal.aborted || request.userStopped) {
        wasAbortedByUser = true
      } else if (!request.runId) {
        setBannerErrorForId(targetId, `发送未确认，请先检查对话记录。 ${message}`)
      } else {
        setBannerErrorForId(targetId, message)
      }
    } finally {
      if (request.stopFallbackTimer) {
        clearTimeout(request.stopFallbackTimer)
        request.stopFallbackTimer = undefined
      }
      activeRequests.current.delete(targetId)
      setSendingForId(targetId, false)
      setDraftForId(targetId, null)
      setRelayQueueForId(targetId, null)
      setRunForId(targetId, null)
      await onFinish(target)

      // Auto-drain next queued message unless user manually stopped without requesting immediate send
      const queued = queuesRef.current.get(targetId) ?? []
      if (queued.length > 0 && (!wasAbortedByUser || request.autoDrainAfterAbort)) {
        const [next, ...rest] = queued
        syncQueue(targetId, rest)
        if (next) {
          void executeRun(target, next.text, next.attachmentIds, undefined, undefined, next.explicitSkillIds)
        }
      }
    }
  }

  const handleSend = async (overrideText?: string, explicitSkillIds?: string[], asyncDispatch?: boolean) => {
    if (!selectedBot || uploadTargets.current.has(selectedId)) return
    const text = (overrideText ?? composerText).trim()
    if (!text && pendingAtts.length === 0) return

    const target = selectedBot
    const attIds = pendingAtts.map(a => a.id)
    const fileNames = pendingAtts.map(a => a.fileName)
    const cleanSkills = explicitSkillIds && explicitSkillIds.length > 0 ? [...new Set(explicitSkillIds)] : undefined

    // If a run is currently active, enqueue the message instead of blocking the user
    if (activeRequests.current.has(target.id)) {
      const current = queuesRef.current.get(target.id) ?? []
      const item: QueuedMessage = {
        id: `q-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        text,
        attachmentIds: attIds,
        fileNames,
        ...(cleanSkills ? { explicitSkillIds: cleanSkills } : {}),
      }
      syncQueue(target.id, [...current, item])
      if (overrideText === undefined) setComposerText('')
      if (attIds.length > 0) setPendingAtts(previous => previous.filter(att => !attIds.includes(att.id)))
      return
    }

    const submittedText = overrideText ?? composerText
    if (overrideText !== undefined) setComposerText(overrideText)
    await executeRun(target, text, attIds, submittedText, undefined, cleanSkills, asyncDispatch)
  }

  const sendQueuedNow = (id: string) => {
    if (!selectedBot) return
    const current = queuesRef.current.get(selectedId) ?? []
    const idx = current.findIndex(item => item.id === id)
    if (idx < 0) return
    const picked = current[idx]!
    const reordered = [picked, ...current.filter(item => item.id !== id)]
    syncQueue(selectedId, reordered)
    if (activeRequests.current.has(selectedId)) {
      handleStop(true)
    } else {
      const [next, ...rest] = reordered
      syncQueue(selectedId, rest)
      if (next) void executeRun(selectedBot, next.text, next.attachmentIds)
    }
  }

  const handleResumeFromMessage = async (messageId: string) => {
    if (!selectedBot || activeRequests.current.has(selectedBot.id)) return
    await executeRun(selectedBot, '', [], undefined, messageId)
  }

  return {
    messages, compaction, setCompaction, historyReady, historyError, hasEarlier, loadingEarlier, scrollAnchor,
    loadMessages, resetHistory, setHistoryRefresh, composerText, setComposerText, pendingAtts,
    setPendingAtts, uploading, uploadFiles, sending, run, runs, relayQueue, draft, bannerError,
    setBannerError, queuedMessages, removeQueuedMessage, updateQueuedMessage, sendQueuedNow,
    handleSend, handleResumeFromMessage, handleStop,
  }
}
