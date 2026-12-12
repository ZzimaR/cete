import { useEffect, useRef, type RefObject } from 'react'
import type { DispatchMode, DeliverySnapshot, OutgoingMessage, CeteStreamEvent, MessageRecord, PublicBotRecord, ToolStep } from '../shared/types.ts'
import { playAvatarCue, type AvatarState } from './avatars.tsx'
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
  consultations?: Map<string, string>
}

const EMPTY_QUEUE: OutgoingMessage[] = []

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
  const pendingSubmissions = useRef(new Map<string, { payload: string; id: string; busy: boolean }>())
  const snapshots = useRef(new Map<string, DeliverySnapshot>())
  const versions = useRef(new Map<string, number>())
  const [run, , runs, setRunForId] = useConversationState<RunState | null>(selectedId, null)
  const [relayQueue, , , setRelayQueueForId] = useConversationState<RelayQueueState | null>(selectedId, null)
  const [draft, , , setDraftForId] = useConversationState<StreamingDraft | null>(selectedId, null)
  const [bannerError, setBannerError, , setBannerErrorForId] = useConversationState(selectedId, '')
  const [queuedMessages, , , setQueuedForId] = useConversationState<OutgoingMessage[]>(selectedId, EMPTY_QUEUE)
  const { messages, setMessages, compaction, setCompaction, historyReady, historyError, hasEarlier, loadingEarlier, scrollAnchor,
    loadMessages, resetHistory, setHistoryRefresh } = useConversationHistory(selectedId, scrollRef, setAtBottom, visible && !sending)
  const { composerText, setComposerText, pendingAtts, setPendingAtts, uploading, uploadFiles, uploadTargets }
    = useConversationDraft(selectedId, activeRequests, setBannerError)

  const handleStop = () => {
    const request = activeRequests.current.get(selectedId)
    const id = request?.watchId ?? snapshots.current.get(selectedId)?.active?.id
    if (id) void changeQueue('stop', id)
    else if (request?.runId) void ceteApi.cancelRun(request.runId).catch(err => setBannerError(String(err)))
    else request?.controller.abort()
  }

  const executeRun = async (target: PublicBotRecord, watchId?: string, resumeFromMessageId?: string) => {
    const targetId = target.id
    setSendingForId(targetId, true)
    setBannerErrorForId(targetId, '')
    setDraftForId(targetId, null)
    setRelayQueueForId(targetId, null)
    setAtBottom(true)
    setRunForId(targetId, { targetId, speakerId: targetId, phase: 'thinking', label: resumeFromMessageId ? '断点续跑中…' : '准备中…' })

    const request: { controller: AbortController; runId?: string; watchId?: string } = {
      controller: new AbortController(), watchId,
    }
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
            setRunForId(targetId, { targetId, speakerId: ev.botId, phase: 'thinking', waiting: true, label: `@${ev.botName} 正在忙，已排队，空闲后继续` })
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
          } else if (ev.type === 'dm-activity') {
            setRunForId(targetId, prev => {
              if (!prev) return prev
              const consultations = new Map(prev.consultations)
              if (ev.active) consultations.set(ev.botId, ev.senderName)
              else consultations.delete(ev.botId)
              return { ...prev, consultations }
            })
          } else if (ev.type === 'tool-call') {
            setDraftForId(targetId, prev => prev ? { ...prev, steps: [...prev.steps, ev.step] } : prev)
            setRunForId(targetId, prev => prev ? { ...prev, phase: 'working', label: ev.step.name === 'cete_dm' ? '私信同事中…' : `调用 ${ev.step.name}` } : prev)
          } else if (ev.type === 'tool-result') {
            setDraftForId(targetId, prev => prev ? { ...prev, steps: prev.steps.map(s => s.callId === ev.step.callId ? ev.step : s) } : prev)
            setRunForId(targetId, prev => prev ? { ...prev, phase: 'thinking', label: '整理结果…' } : prev)
          } else if (ev.type === 'bot-pass') {
            setDraftForId(targetId, null)
            setRunForId(targetId, prev => prev ? { ...prev, phase: 'thinking', label: `${ev.botName} 无补充，跳过…` } : prev)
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
      setSendingForId(targetId, false)
      setDraftForId(targetId, null)
      setRelayQueueForId(targetId, null)
      setRunForId(targetId, null)
      await onFinish(target)
    }
  }

  const sync = async (target: PublicBotRecord, body?: Record<string, unknown>) => {
    const id = target.id
    const version = (versions.current.get(id) ?? 0) + 1
    versions.current.set(id, version)
    const next = await ceteApi.outbox(id, body)
    if (versions.current.get(id) !== version) return
    const previous = snapshots.current.get(id)
    snapshots.current.set(id, next)
    setQueuedForId(id, next.queued.length ? next.queued : EMPTY_QUEUE)
    if (previous?.revision !== next.revision || previous?.active?.id !== next.active?.id) {
      void loadMessages(id)
    }
    if (activeRequests.current.has(id)) return
    if (next.active?.local) {
      void executeRun(target, next.active.id)
    } else if (next.active) {
      const label = next.active.waitingFor ? `@${next.active.waitingFor} 正在忙，已排队，空闲后继续` : '正在处理…'
      setRunForId(id, { targetId: id, speakerId: id, phase: 'thinking', waiting: Boolean(next.active.waitingFor), label })
      setSendingForId(id, true)
    } else if (previous?.active || body?.action === 'submit' || (previous && previous.revision !== next.revision)) {
      void onFinish(target)
      setRunForId(id, null)
      setSendingForId(id, false)
    }
  }

  const refresh = useRef(sync)
  refresh.current = sync
  useEffect(() => {
    if (!visible || !selectedBot) return
    let disposed = false
    let timer: number | undefined
    const poll = async () => {
      try {
        if (!document.hidden) await refresh.current(selectedBot)
      } catch { /* Keep the last known queue while reconnecting. */ }
      if (!disposed) timer = window.setTimeout(poll, snapshots.current.get(selectedId)?.active ? 1200 : 4000)
    }
    void poll()
    window.addEventListener('focus', pollOnce)
    function pollOnce() { if (selectedBot) void refresh.current(selectedBot).catch(() => {}) }
    return () => {
      disposed = true
      window.clearTimeout(timer)
      window.removeEventListener('focus', pollOnce)
    }
  }, [selectedId, visible, Boolean(selectedBot)])

  useEffect(() => () => {
    for (const request of activeRequests.current.values()) {
      if (request.watchId) request.controller.abort()
    }
  }, [])

  const changeQueue = async (action: string, id: string, text?: string) => {
    if (!selectedBot) return
    try {
      await sync(selectedBot, { action, id, text })
    } catch (error) { setBannerError(String(error)) }
  }
  const removeQueuedMessage = (id: string) => changeQueue('remove', id)
  const updateQueuedMessage = (id: string, text: string) => changeQueue('edit', id, text)
  const sendQueuedNow = (id: string) => changeQueue('promote', id)

  const handleSend = async (overrideText?: string, explicitSkillIds?: string[], dispatchMode: DispatchMode = 'chat') => {
    if (!selectedBot || uploadTargets.current.has(selectedId)) return
    const submitted = overrideText ?? composerText
    const text = submitted.trim()
    const attachmentIds = pendingAtts.map(a => a.id)
    if (!text && !attachmentIds.length) return
    const message = { text, attachmentIds, explicitSkillIds, dispatchMode }
    const payload = JSON.stringify(message)
    const prior = pendingSubmissions.current.get(selectedId)
    if (prior?.busy) {
      setBannerError('正在确认上一条消息，请稍后发送。')
      return
    }
    const id = prior?.payload === payload ? prior.id : Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-')
    pendingSubmissions.current.set(selectedId, { payload, id, busy: true })
    setBannerError('')
    try {
      await sync(selectedBot, { ...message, action: 'submit', id })
      pendingSubmissions.current.delete(selectedId)
      setComposerText(previous => previous === submitted ? '' : previous)
      setPendingAtts(previous => previous.filter(a => !attachmentIds.includes(a.id)))
      setAtBottom(true)
      return true
    } catch (error) {
      pendingSubmissions.current.set(selectedId, { payload, id, busy: false })
      setBannerError('发送未确认，可重试。' + String(error))
      return false
    }
  }

  const handleResumeFromMessage = async (messageId: string) => {
    if (!selectedBot || sending) return
    await executeRun(selectedBot, undefined, messageId)
  }

  return {
    messages, compaction, setCompaction, historyReady, historyError, hasEarlier, loadingEarlier, scrollAnchor,
    loadMessages, resetHistory, setHistoryRefresh, composerText, setComposerText, pendingAtts,
    setPendingAtts, uploading, uploadFiles, sending, run, runs, relayQueue, draft, bannerError,
    setBannerError, queuedMessages, sendingQueuedId: activeRequests.current.get(selectedId)?.watchId,
    removeQueuedMessage, updateQueuedMessage, sendQueuedNow,
    handleSend, handleResumeFromMessage, handleStop,
  }
}
