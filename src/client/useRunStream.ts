import { updateThinking, type ThinkingTime } from '../shared/thinking.ts'
import { t } from './i18n.ts'
import { failureText } from './attention/failure.ts'
import { useEffect, useRef, type RefObject } from 'react'
import type { DispatchMode, CeteStreamEvent, MessageQuote, MessageRecord, PublicBotRecord, ToolStep } from '../shared/types.ts'
import { playAvatarCue, type AvatarState } from './avatars.tsx'
import { useOutbox, type Submission } from './useOutbox.ts'
import { ceteApi } from './api.ts'
import { useConversationState, useConversationDraft, useConversationHistory } from './conversation.ts'

export interface StreamingDraft extends ThinkingTime {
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
  waiting?: boolean
  recovering?: boolean
  consultations?: Map<string, string>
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

export function useRunStream(
  targetId: string,
  scope: { key: string; sessionId?: string; sendDraft?: (submission: Submission) => Promise<void> },
  selectedBot: PublicBotRecord | null,
  scrollRef: RefObject<HTMLDivElement | null>,
  setAtBottom: (value: boolean) => void,
  visible: boolean,
  onFinish: (target: PublicBotRecord) => Promise<void>,
) {
  const { key: sessionKey, sessionId, sendDraft } = scope
  const [sending, , , setSendingForId] = useConversationState(sessionKey, false)
  const activeRequests = useRef(new Map<string, { controller: AbortController; watchId?: string; runId?: string }>())
  const [run, , runs, setRunForId] = useConversationState<RunState | null>(sessionKey, null)
  const [relayQueue, , , setRelayQueueForId] = useConversationState<RelayQueueState | null>(sessionKey, null)
  const [draft, , , setDraftForId] = useConversationState<StreamingDraft | null>(sessionKey, null)
  const [replyTo, setReplyTo, , setReplyToForId] = useConversationState<MessageQuote | null>(sessionKey, null)
  const [bannerError, setBannerError, , setBannerErrorForId] = useConversationState(sessionKey, '')
  const { messages, setMessages, compaction, setCompaction, historyReady, historyError, hasEarlier, earlierUsage, loadingEarlier, scrollAnchor,
    loadMessages, resetHistory, setHistoryRefresh } = useConversationHistory(sessionKey, scrollRef, setAtBottom, visible && !sending, targetId, sessionId, Boolean(sendDraft))
  const { composerText, setComposerText, draftTexts, setTextForId, attachmentsById, pendingAtts, setPendingAtts, uploading, uploadFiles, uploadTargets }
    = useConversationDraft(sessionKey, setBannerError)

  const [stopId, setStopId, , setStopIdForId] = useConversationState(sessionKey, '')
  const handleStop = async () => {
    const request = activeRequests.current.get(sessionKey)
    const id = request?.watchId ?? activeId()
    const key = id ?? request?.runId
    if (!key) return request?.controller.abort()
    setStopId(key)
    const reset = () => setStopId(current => current === key ? '' : current)
    if (id) {
      if (!await stopDelivery(id)) reset()
    } else {
      try {
        await ceteApi.cancelRun(key)
      } catch (error) {
        reset()
        setBannerError(String(error))
      }
    }
  }

  const executeRun = async (target: PublicBotRecord, watchId?: string, resumeFromMessageId?: string) => {
    const targetId = target.id
    setSendingForId(sessionKey, true)
    setBannerErrorForId(sessionKey, '')
    setDraftForId(sessionKey, null)
    setRelayQueueForId(sessionKey, null)
    setAtBottom(true)
    setRunForId(sessionKey, { targetId, speakerId: targetId, phase: 'thinking', label: resumeFromMessageId ? t("断点续跑中…") : t("准备中…") })

    const request: { controller: AbortController; runId?: string; watchId?: string } = {
      controller: new AbortController(), watchId,
    }
    const pendingTools = new Map<string, string>()
    let targetErrorSeen = false
    // A failed reply explains itself in the conversation. Repeat it in the banner only without one.
    let failureShown = false
    let lastEvent = -1
    activeRequests.current.set(sessionKey, request)
    try {
      await ceteApi.sendStream(
        { botId: targetId, sessionId, text: '', watchId, resumeFromMessageId },
        (ev: CeteStreamEvent) => {
          if (ev.targetId !== undefined && ev.targetId !== targetId) return
          if (ev.sessionId !== undefined && ev.sessionId !== sessionKey) return
          if (ev.eventSeq !== undefined) {
            if (ev.eventSeq <= lastEvent) return
            lastEvent = ev.eventSeq
          }
          if (ev.type === 'run-start') {
            request.runId = ev.runId
            setMessages(prev => appendUniqueMessage(prev, ev.userMessage))
          } else if (ev.type === 'agent-waiting') {
            setRunForId(sessionKey, { targetId, speakerId: ev.botId, phase: 'thinking', waiting: true, label: t("@{name} 正在忙，已排队，空闲后继续", { name: ev.botName }) })
          } else if (ev.type === 'queue-update') {
            setRelayQueueForId(sessionKey, {
              currentBotId: ev.currentBotId,
              queuedBotIds: ev.queuedBotIds,
              turnIndex: ev.turnIndex,
              maxTurns: ev.maxTurns,
            })
          } else if (ev.type === 'bot-start') {
            pendingTools.clear()
            setDraftForId(sessionKey, {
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
            setRunForId(sessionKey, { targetId, speakerId: ev.botId, phase: 'thinking', label: ev.replyToBotName ? t("回应 @{name}…", { name: ev.replyToBotName }) : t("正在思考") })
          } else if (ev.type === 'reasoning-delta') {
            setDraftForId(sessionKey, prev => prev ? { ...prev, reasoning: prev.reasoning + ev.delta, ...updateThinking(prev, true) } : prev)
            setRunForId(sessionKey, prev => prev && prev.label !== t("正在思考") ? { ...prev, phase: 'thinking', label: t("正在思考") } : prev)
          } else if (ev.type === 'text-delta') {
            setDraftForId(sessionKey, prev => prev ? { ...prev, text: prev.text + ev.delta, ...updateThinking(prev, false) } : prev)
            setRunForId(sessionKey, prev => prev && prev.label !== t("正在回复…") ? { ...prev, phase: 'working', label: t("正在回复…") } : prev)
          } else if (ev.type === 'dm-activity') {
            setRunForId(sessionKey, prev => {
              if (!prev) return prev
              const consultations = new Map(prev.consultations)
              if (ev.active) consultations.set(ev.botId, ev.senderName)
              else consultations.delete(ev.botId)
              return { ...prev, consultations }
            })
          } else if (ev.type === 'tool-call') {
            setDraftForId(sessionKey, prev => prev ? { ...prev, ...updateThinking(prev, false), steps: [...prev.steps, ev.step] } : prev)
            const known: Record<string, string> = {
              cete_dm: t("私信同事中…"),
              cete_handoff: t("移交发言"),
              cete_delegate_async: t("派发后台任务"),
              cete_task_status: t("查询任务状态"),
              subagent: t("启动子代理"),
              subagent_fork: t("启动子代理"),
            }
            const label = known[ev.step.name] ?? t("调用 {name}", { name: ev.step.name })
            if (ev.step.status === 'running') pendingTools.set(ev.step.callId, label)
            setRunForId(sessionKey, prev => prev ? { ...prev, phase: 'working', label } : prev)
          } else if (ev.type === 'tool-result') {
            setDraftForId(sessionKey, prev => prev ? { ...prev, steps: prev.steps.map(s => s.callId === ev.step.callId ? ev.step : s) } : prev)
            pendingTools.delete(ev.step.callId)
            const next = pendingTools.values().next().value
            setRunForId(sessionKey, prev => prev ? { ...prev, phase: next ? 'working' : 'thinking', label: next ?? t("整理结果…") } : prev)
          } else if (ev.type === 'bot-pass') {
            if (ev.replacesMessageId) setMessages(prev => prev.filter(m => m.id !== ev.replacesMessageId))
            setDraftForId(sessionKey, null)
            setRunForId(sessionKey, prev => prev ? { ...prev, phase: 'thinking', label: t("{name} 无补充，跳过…", { name: ev.botName }) } : prev)
          } else if (ev.type === 'bot-done' || ev.type === 'bot-error') {
            setDraftForId(sessionKey, null)
            const message = ev.message
            if (ev.type === 'bot-error') {
              if (ev.botId === targetId) targetErrorSeen = true
              if (message) failureShown = true
              if (message?.status !== 'aborted') playAvatarCue(ev.botId, 'error')
            } else if (message?.status === 'done') {
              playAvatarCue(ev.botId, 'done')
            }
            if (message) {
              setMessages(prev => appendUniqueMessage(
                ev.replacesMessageId ? prev.filter(m => m.id !== ev.replacesMessageId) : prev,
                message,
              ))
            }
          } else if (ev.type === 'run-error') {
            setDraftForId(sessionKey, null)
            setRelayQueueForId(sessionKey, null)
            if (!failureShown) setBannerErrorForId(sessionKey, failureText(ev.error))
            if (!targetErrorSeen && !request.controller.signal.aborted) playAvatarCue(targetId, 'error')
          } else if (ev.type === 'run-done') {
            setDraftForId(sessionKey, null)
            setRelayQueueForId(sessionKey, null)
            if (target.kind === 'room') {
              playAvatarCue(targetId, ev.replies.some(reply => reply.status === 'error') ? 'error' : 'done')
            }
          }
        },
        request.controller.signal,
      )
    } catch (err) {
      if (!request.controller.signal.aborted && !watchId) setBannerErrorForId(sessionKey, failureText(err instanceof Error ? err.message : String(err)))
    } finally {
      activeRequests.current.delete(sessionKey)
      setStopIdForId(sessionKey, '')
      setSendingForId(sessionKey, false)
      setDraftForId(sessionKey, null)
      setRelayQueueForId(sessionKey, null)
      setRunForId(sessionKey, null)
      await onFinish(target)
    }
  }

  const { queuedMessages, activeId, stopDelivery, submit, removeQueuedMessage, updateQueuedMessage, sendQueuedNow, resumeQueue }
    = useOutbox(sessionKey, selectedBot, visible && !sendDraft, sessionId, setBannerError, (target, next, previous, submitted) => {
      const id = sessionKey
      if (previous?.revision !== next.revision || previous?.active?.id !== next.active?.id
        || previous?.historyRevision !== next.historyRevision) {
        void loadMessages(target.id)
      }
      if (activeRequests.current.has(id)) return
      if (next.active?.id !== previous?.active?.id) setStopIdForId(id, '')
      if (next.active?.local) {
        void executeRun(target, next.active.id)
      } else if (next.active?.recoveryRemainingMs !== undefined) {
        const seconds = Math.ceil(next.active.recoveryRemainingMs / 1000)
        const label = seconds > 0
          ? t("正在核对执行状态，{seconds} 秒后重新检查。", { seconds })
          : t("正在核对原宿主状态，待发消息将按顺序继续。")
        setRunForId(id, { targetId: target.id, speakerId: target.id, phase: 'waiting', waiting: true, recovering: true, label })
        setSendingForId(id, true)
      } else if (next.active) {
        const label = next.active.waitingFor ? t("@{name} 正在忙，已排队，空闲后继续", { name: next.active.waitingFor }) : t("正在处理…")
        setRunForId(id, { targetId: target.id, speakerId: target.id, phase: 'thinking', waiting: Boolean(next.active.waitingFor), label })
        setSendingForId(id, true)
      } else if (previous?.active || submitted || (previous && previous.revision !== next.revision)) {
        void onFinish(target)
        setRunForId(id, null)
        setSendingForId(id, false)
      }
    })

  useEffect(() => () => {
    for (const request of activeRequests.current.values()) {
      if (request.watchId) request.controller.abort()
    }
  }, [])

  const handleSend = async (
    overrideText?: string,
    explicitSkillIds?: string[],
    dispatchMode: DispatchMode = 'chat',
    reviewReworks?: number,
    overrideAttachmentIds?: string[],
    overrideReplyTo?: MessageQuote | null,
  ) => {
    if (!selectedBot || uploadTargets.current.has(sessionKey)) return
    const submitted = overrideText ?? composerText
    const text = submitted.trim()
    const usingDraftAttachments = overrideAttachmentIds === undefined
    const attachmentIds = usingDraftAttachments ? pendingAtts.map(a => a.id) : overrideAttachmentIds
    const usingDraftReply = overrideReplyTo === undefined
    const activeReply = usingDraftReply ? replyTo : overrideReplyTo
    if (!text && !attachmentIds.length) return
    const outgoing: Submission = {
      text, attachmentIds, explicitSkillIds, dispatchMode, reviewReworks,
      ...(activeReply ? { replyTo: activeReply } : {}),
    }
    if (sendDraft) {
      try {
        setBannerError('')
        await sendDraft(outgoing)
      } catch (error) {
        setBannerError(error instanceof Error ? error.message : String(error))
        return false
      }
    } else if (!await submit(outgoing)) return false
    setComposerText(previous => previous === submitted ? '' : previous)
    if (usingDraftAttachments) {
      setPendingAtts(previous => previous.filter(a => !attachmentIds.includes(a.id)))
    }
    if (usingDraftReply && activeReply) {
      setReplyToForId(sessionKey, prev => prev?.messageId === activeReply.messageId ? null : prev)
    }
    setAtBottom(true)
    return true
  }

  const handleResumeFromMessage = async (messageId: string) => {
    if (!selectedBot || sending) return
    await executeRun(selectedBot, undefined, messageId)
  }

  return {
    sessionId, draftTexts, setTextForId, attachmentsById, uploadTargets,
    messages, compaction, setCompaction, historyReady, historyError, hasEarlier, earlierUsage, loadingEarlier, scrollAnchor,
    loadMessages, resetHistory, setHistoryRefresh, composerText, setComposerText, pendingAtts,
    setPendingAtts, replyTo, setReplyTo, uploading, uploadFiles, sending, run, runs, relayQueue, draft, bannerError,
    setBannerError, queuedMessages,
    removeQueuedMessage, updateQueuedMessage, sendQueuedNow, resumeQueue,
    handleSend, handleResumeFromMessage, handleStop, stopping: Boolean(stopId),
  }
}
