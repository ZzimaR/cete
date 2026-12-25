import { updateThinking, type ThinkingTime } from '../shared/thinking.ts'
import { t } from './i18n.ts'
import { useEffect, useRef, type RefObject } from 'react'
import type { DispatchMode, CeteStreamEvent, MessageRecord, PublicBotRecord, ToolStep } from '../shared/types.ts'
import { playAvatarCue, type AvatarState } from './avatars.tsx'
import { useOutbox } from './useOutbox.ts'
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
  selectedId: string,
  selectedBot: PublicBotRecord | null,
  scrollRef: RefObject<HTMLDivElement | null>,
  setAtBottom: (value: boolean) => void,
  visible: boolean,
  onFinish: (target: PublicBotRecord) => Promise<void>,
) {
  const [sending, , , setSendingForId] = useConversationState(selectedId, false)
  const activeRequests = useRef(new Map<string, { controller: AbortController; watchId?: string; runId?: string }>())
  const [run, , runs, setRunForId] = useConversationState<RunState | null>(selectedId, null)
  const [relayQueue, , , setRelayQueueForId] = useConversationState<RelayQueueState | null>(selectedId, null)
  const [draft, , , setDraftForId] = useConversationState<StreamingDraft | null>(selectedId, null)
  const [bannerError, setBannerError, , setBannerErrorForId] = useConversationState(selectedId, '')
  const { messages, setMessages, compaction, setCompaction, historyReady, historyError, hasEarlier, loadingEarlier, scrollAnchor,
    loadMessages, resetHistory, setHistoryRefresh } = useConversationHistory(selectedId, scrollRef, setAtBottom, visible && !sending)
  const { composerText, setComposerText, pendingAtts, setPendingAtts, uploading, uploadFiles, uploadTargets }
    = useConversationDraft(selectedId, setBannerError)

  const [stopId, setStopId, , setStopIdForId] = useConversationState(selectedId, '')
  const handleStop = async () => {
    const request = activeRequests.current.get(selectedId)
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
    setSendingForId(targetId, true)
    setBannerErrorForId(targetId, '')
    setDraftForId(targetId, null)
    setRelayQueueForId(targetId, null)
    setAtBottom(true)
    setRunForId(targetId, { targetId, speakerId: targetId, phase: 'thinking', label: resumeFromMessageId ? t("断点续跑中…") : t("准备中…") })

    const request: { controller: AbortController; runId?: string; watchId?: string } = {
      controller: new AbortController(), watchId,
    }
    const pendingTools = new Map<string, string>()
    let targetErrorSeen = false
    activeRequests.current.set(targetId, request)
    try {
      await ceteApi.sendStream(
        { botId: targetId, text: '', watchId, resumeFromMessageId },
        (ev: CeteStreamEvent) => {
          if (ev.type === 'run-start') {
            request.runId = ev.runId
            setMessages(prev => appendUniqueMessage(prev, ev.userMessage))
          } else if (ev.type === 'agent-waiting') {
            setRunForId(targetId, { targetId, speakerId: ev.botId, phase: 'thinking', waiting: true, label: t("@{name} 正在忙，已排队，空闲后继续", { name: ev.botName }) })
          } else if (ev.type === 'queue-update') {
            setRelayQueueForId(targetId, {
              currentBotId: ev.currentBotId,
              queuedBotIds: ev.queuedBotIds,
              turnIndex: ev.turnIndex,
              maxTurns: ev.maxTurns,
            })
          } else if (ev.type === 'bot-start') {
            pendingTools.clear()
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
            setRunForId(targetId, { targetId, speakerId: ev.botId, phase: 'thinking', label: ev.replyToBotName ? t("回应 @{name}…", { name: ev.replyToBotName }) : t("正在思考") })
          } else if (ev.type === 'reasoning-delta') {
            setDraftForId(targetId, prev => prev ? { ...prev, reasoning: prev.reasoning + ev.delta, ...updateThinking(prev, true) } : prev)
            setRunForId(targetId, prev => prev && prev.label !== t("正在思考") ? { ...prev, phase: 'thinking', label: t("正在思考") } : prev)
          } else if (ev.type === 'text-delta') {
            setDraftForId(targetId, prev => prev ? { ...prev, text: prev.text + ev.delta, ...updateThinking(prev, false) } : prev)
            setRunForId(targetId, prev => prev && prev.label !== t("正在回复…") ? { ...prev, phase: 'working', label: t("正在回复…") } : prev)
          } else if (ev.type === 'dm-activity') {
            setRunForId(targetId, prev => {
              if (!prev) return prev
              const consultations = new Map(prev.consultations)
              if (ev.active) consultations.set(ev.botId, ev.senderName)
              else consultations.delete(ev.botId)
              return { ...prev, consultations }
            })
          } else if (ev.type === 'tool-call') {
            setDraftForId(targetId, prev => prev ? { ...prev, ...updateThinking(prev, false), steps: [...prev.steps, ev.step] } : prev)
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
            setRunForId(targetId, prev => prev ? { ...prev, phase: 'working', label } : prev)
          } else if (ev.type === 'tool-result') {
            setDraftForId(targetId, prev => prev ? { ...prev, steps: prev.steps.map(s => s.callId === ev.step.callId ? ev.step : s) } : prev)
            pendingTools.delete(ev.step.callId)
            const next = pendingTools.values().next().value
            setRunForId(targetId, prev => prev ? { ...prev, phase: next ? 'working' : 'thinking', label: next ?? t("整理结果…") } : prev)
          } else if (ev.type === 'bot-pass') {
            if (ev.replacesMessageId) setMessages(prev => prev.filter(m => m.id !== ev.replacesMessageId))
            setDraftForId(targetId, null)
            setRunForId(targetId, prev => prev ? { ...prev, phase: 'thinking', label: t("{name} 无补充，跳过…", { name: ev.botName }) } : prev)
          } else if (ev.type === 'bot-done' || ev.type === 'bot-error') {
            setDraftForId(targetId, null)
            const message = ev.message
            if (ev.type === 'bot-error') {
              if (ev.botId === targetId) targetErrorSeen = true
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
            setDraftForId(targetId, null)
            setRelayQueueForId(targetId, null)
            setBannerErrorForId(targetId, ev.error)
            if (!targetErrorSeen && !request.controller.signal.aborted) playAvatarCue(targetId, 'error')
          } else if (ev.type === 'run-done') {
            setDraftForId(targetId, null)
            setRelayQueueForId(targetId, null)
            if (target.kind === 'room') {
              playAvatarCue(targetId, ev.replies.some(reply => reply.status === 'error') ? 'error' : 'done')
            }
          }
        },
        request.controller.signal,
      )
    } catch (err) {
      if (!request.controller.signal.aborted && !watchId) setBannerErrorForId(targetId, String(err))
    } finally {
      activeRequests.current.delete(targetId)
      setStopIdForId(targetId, '')
      setSendingForId(targetId, false)
      setDraftForId(targetId, null)
      setRelayQueueForId(targetId, null)
      setRunForId(targetId, null)
      await onFinish(target)
    }
  }

  const { queuedMessages, activeId, stopDelivery, submit, removeQueuedMessage, updateQueuedMessage, sendQueuedNow }
    = useOutbox(selectedId, selectedBot, visible, setBannerError, (target, next, previous, submitted) => {
      const id = target.id
      if (previous?.revision !== next.revision || previous?.active?.id !== next.active?.id
        || previous?.historyRevision !== next.historyRevision) {
        void loadMessages(id)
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
        setRunForId(id, { targetId: id, speakerId: id, phase: 'waiting', waiting: true, recovering: true, label })
        setSendingForId(id, true)
      } else if (next.active) {
        const label = next.active.waitingFor ? t("@{name} 正在忙，已排队，空闲后继续", { name: next.active.waitingFor }) : t("正在处理…")
        setRunForId(id, { targetId: id, speakerId: id, phase: 'thinking', waiting: Boolean(next.active.waitingFor), label })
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
  ) => {
    if (!selectedBot || uploadTargets.current.has(selectedId)) return
    const submitted = overrideText ?? composerText
    const text = submitted.trim()
    const usingDraftAttachments = overrideAttachmentIds === undefined
    const attachmentIds = usingDraftAttachments ? pendingAtts.map(a => a.id) : overrideAttachmentIds
    if (!text && !attachmentIds.length) return
    if (!await submit({ text, attachmentIds, explicitSkillIds, dispatchMode, reviewReworks })) return false
    setComposerText(previous => previous === submitted ? '' : previous)
    if (usingDraftAttachments) {
      setPendingAtts(previous => previous.filter(a => !attachmentIds.includes(a.id)))
    }
    setAtBottom(true)
    return true
  }

  const handleResumeFromMessage = async (messageId: string) => {
    if (!selectedBot || sending) return
    await executeRun(selectedBot, undefined, messageId)
  }

  return {
    messages, compaction, setCompaction, historyReady, historyError, hasEarlier, loadingEarlier, scrollAnchor,
    loadMessages, resetHistory, setHistoryRefresh, composerText, setComposerText, pendingAtts,
    setPendingAtts, uploading, uploadFiles, sending, run, runs, relayQueue, draft, bannerError,
    setBannerError, queuedMessages,
    removeQueuedMessage, updateQueuedMessage, sendQueuedNow,
    handleSend, handleResumeFromMessage, handleStop, stopping: Boolean(stopId),
  }
}
