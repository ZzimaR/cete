import { t } from './i18n.ts'
import { useEffect, useRef } from 'react'
import type { DeliverySnapshot, DispatchMode, OutgoingMessage, PublicBotRecord } from '../shared/types.ts'
import { ceteApi } from './api.ts'
import { useConversationState } from './conversation.ts'

const EMPTY_QUEUE: OutgoingMessage[] = []

type Submission = Pick<OutgoingMessage, 'text' | 'attachmentIds' | 'explicitSkillIds' | 'reviewReworks'> & { dispatchMode: DispatchMode }

export function useOutbox(
  selectedId: string,
  selectedBot: PublicBotRecord | null,
  visible: boolean,
  setBannerError: (message: string) => void,
  onSnapshot: (target: PublicBotRecord, next: DeliverySnapshot, previous: DeliverySnapshot | undefined, submitted: boolean) => void,
) {
  const pendingSubmissions = useRef(new Map<string, { payload: string; id: string; busy: boolean }>())
  const snapshots = useRef(new Map<string, DeliverySnapshot>())
  const versions = useRef(new Map<string, number>())
  const [queuedMessages, , , setQueuedForId] = useConversationState<OutgoingMessage[]>(selectedId, EMPTY_QUEUE)

  const sync = async (target: PublicBotRecord, body?: Record<string, unknown>) => {
    const id = target.id
    const version = (versions.current.get(id) ?? 0) + 1
    versions.current.set(id, version)
    const next = await ceteApi.outbox(id, body)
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

  const changeQueue = async (action: string, id: string, text?: string) => {
    if (!selectedBot) return
    try {
      await sync(selectedBot, { action, id, text })
      return true
    } catch (error) {
      setBannerError(error instanceof Error ? error.message : String(error))
      return false
    }
  }
  const removeQueuedMessage = (id: string) => changeQueue('remove', id)
  const updateQueuedMessage = (id: string, text: string) => changeQueue('edit', id, text)
  const sendQueuedNow = (id: string) => changeQueue('promote', id)

  const submit = async (message: Submission) => {
    if (!selectedBot) return false
    const payload = JSON.stringify(message)
    const prior = pendingSubmissions.current.get(selectedId)
    if (prior?.busy) {
      setBannerError(t("正在确认上一条消息，请稍后发送。"))
      return false
    }
    const id = prior?.payload === payload ? prior.id : Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-')
    pendingSubmissions.current.set(selectedId, { payload, id, busy: true })
    setBannerError('')
    try {
      await sync(selectedBot, { ...message, action: 'submit', id })
      pendingSubmissions.current.delete(selectedId)
      return true
    } catch (error) {
      pendingSubmissions.current.set(selectedId, { payload, id, busy: false })
      if (error instanceof Error && error.cause === 'CETE_MESSAGE_CONFLICT') {
        setBannerError(t("消息编号冲突，请先核对队列和历史记录，避免重复发送。"))
      } else {
        setBannerError(t("发送未确认，可重试。") + String(error))
      }
      return false
    }
  }

  const activeId = () => snapshots.current.get(selectedId)?.active?.id
  const stopDelivery = (id: string) => changeQueue('stop', id)
  return { queuedMessages, activeId, stopDelivery, submit, removeQueuedMessage, updateQueuedMessage, sendQueuedNow }
}
