import { retainError } from '../../api/http.ts'
import { displayError, t } from '../../i18n/index.ts'
import { useEffect, useRef } from 'react'
import type { OutboxPayload } from '@cete/contracts/requests.ts'
import type { DeliverySnapshot, DispatchMode, OutgoingMessage, PublicBotRecord } from '@cete/contracts/types.ts'
import { ceteApi } from '../../api/index.ts'
import { useConversationState } from './conversation.ts'

const EMPTY_QUEUE: OutgoingMessage[] = []

export type Submission = Pick<OutgoingMessage, 'text' | 'attachmentIds' | 'explicitSkillIds' | 'replyTo' | 'moreQuotes' | 'reviewReworks' | 'replyOrder'> & { dispatchMode: DispatchMode }

export function useOutbox(
  sessionKey: string,
  selectedBot: PublicBotRecord | null,
  visible: boolean,
  sessionId: string | undefined,
  setBannerError: (message: Error | string) => void,
  onSnapshot: (target: PublicBotRecord, next: DeliverySnapshot, previous: DeliverySnapshot | undefined, submitted: boolean) => void,
) {
  const pendingSubmissions = useRef(new Map<string, { payload: string; id: string; busy: boolean }>())
  const snapshots = useRef(new Map<string, DeliverySnapshot>())
  const versions = useRef(new Map<string, number>())
  const [queuedMessages, , , setQueuedForId] = useConversationState<OutgoingMessage[]>(sessionKey, EMPTY_QUEUE)

  const sync = async (target: PublicBotRecord, body?: OutboxPayload) => {
    if (target.id !== selectedBot?.id || sessionKey.startsWith('draft:')) return
    const id = sessionKey
    const version = (versions.current.get(id) ?? 0) + 1
    versions.current.set(id, version)
    const next = await ceteApi.outbox(target.id, body, sessionId)
    if (versions.current.get(id) !== version) return
    const previous = snapshots.current.get(id)
    snapshots.current.set(id, next)
    setQueuedForId(id, next.queued.length ? next.queued : EMPTY_QUEUE)
    onSnapshot(target, next, previous, body?.action === 'submit')
  }

  const refresh = useRef(sync)
  refresh.current = sync
  useEffect(() => {
    if (!visible || !selectedBot) return
    let disposed = false
    let timer: number | undefined
    const poll = async () => {
      try {
        if (!disposed && !document.hidden) await refresh.current(selectedBot)
      } catch { /* Keep the last known queue while reconnecting. */ }
      if (!disposed) timer = window.setTimeout(poll, snapshots.current.get(sessionKey)?.active ? 1200 : 4000)
    }
    void poll()
    window.addEventListener('focus', pollOnce)
    function pollOnce() { if (!disposed && selectedBot) void refresh.current(selectedBot).catch(() => {}) }
    return () => {
      disposed = true
      window.clearTimeout(timer)
      window.removeEventListener('focus', pollOnce)
    }
  }, [sessionKey, visible, Boolean(selectedBot)])

  const changeQueue = async (action: OutboxPayload['action'], id: string, text?: string) => {
    if (!selectedBot) return
    try {
      await sync(selectedBot, { action, id, text })
      return true
    } catch (error) {
      setBannerError(retainError(error))
      return false
    }
  }
  const removeQueuedMessage = (id: string) => changeQueue('remove', id)
  const updateQueuedMessage = (id: string, text: string) => changeQueue('edit', id, text)
  const sendQueuedNow = (id: string) => changeQueue('promote', id)
  const interruptQueuedNow = (id: string) => changeQueue('interrupt', id)
  const resumeQueue = (id: string) => changeQueue('resume', id)

  const submit = async (message: Submission, options?: { interrupt?: boolean }) => {
    if (!selectedBot) return false
    const interrupt = options?.interrupt === true
    const payload = JSON.stringify(message)
    const prior = pendingSubmissions.current.get(sessionKey)
    if (prior?.busy) {
      setBannerError(t("Confirming the previous message. Send again in a moment."))
      return false
    }
    const id = prior?.payload === payload ? prior.id : Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-')
    pendingSubmissions.current.set(sessionKey, { payload, id, busy: true })
    setBannerError('')
    try {
      await sync(selectedBot, { ...message, action: 'submit', id, ...(interrupt ? { interrupt: true } : {}) })
      pendingSubmissions.current.delete(sessionKey)
      return true
    } catch (error) {
      pendingSubmissions.current.set(sessionKey, { payload, id, busy: false })
      if (error instanceof Error && error.cause === 'CETE_MESSAGE_CONFLICT') {
        setBannerError(t("Message IDs conflict. Check the queue and history before sending again."))
      } else {
        setBannerError(t("The send was not confirmed. Try again. {error}", { error: displayError(error) }))
      }
      return false
    }
  }

  const activeId = () => snapshots.current.get(sessionKey)?.active?.id
  const stopDelivery = (id: string) => changeQueue('stop', id)
  const syncNow = () => { if (selectedBot) void refresh.current(selectedBot).catch(() => {}) }
  return { queuedMessages, activeId, stopDelivery, submit, removeQueuedMessage, updateQueuedMessage, sendQueuedNow, interruptQueuedNow, resumeQueue, syncNow }
}
