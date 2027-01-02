import { retainError } from '../../api/http.ts'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import type { CompactionSummary, MessageRecord, PublicAttachment } from '@cete/contracts/types.ts'
import { ceteApi } from '../../api/index.ts'
import type { SessionUsage } from '@cete/contracts/sessions/telemetry.ts'

export function useConversationState<T>(id: string, initial: T) {
  const [values, setValues] = useState(new Map<string, T>())
  const setForId = useCallback((targetId: string, update: React.SetStateAction<T>) => {
    setValues(previous => {
      const value = typeof update === 'function'
        ? (update as (value: T) => T)(previous.get(targetId) ?? initial)
        : update
      if (Object.is(value, previous.get(targetId) ?? initial)) return previous
      const next = new Map(previous)
      if (value === initial) next.delete(targetId)
      else next.set(targetId, value)
      return next
    })
  }, [initial])
  const setValue = useCallback((update: React.SetStateAction<T>) => {
    setForId(id, update)
  }, [id, setForId])
  return [values.get(id) ?? initial, setValue, values, setForId] as const
}

const EMPTY_ATTACHMENTS: PublicAttachment[] = []
const EMPTY_HISTORY: MessageRecord[] = []

export function useConversationDraft(selectedId: string, setBannerError: (error: Error | string) => void) {
  const [composerText, setComposerText, draftTexts, setTextForId] = useConversationState(selectedId, '')
  const [pendingAtts, setPendingAtts, attachmentsById, setAttachmentsForId] = useConversationState(selectedId, EMPTY_ATTACHMENTS)
  const uploadTargets = useRef(new Set<string>())
  const [uploading, setUploading] = useConversationState(selectedId, false)
  const uploadFiles = async (files: FileList | File[]) => {
    const arr = Array.from(files)
    if (!selectedId || arr.length === 0 || uploadTargets.current.has(selectedId)) return
    uploadTargets.current.add(selectedId)
    setUploading(true)
    try {
      for (const file of arr) {
        const uploaded = await ceteApi.uploadFile(file)
        setPendingAtts(prev => [...prev, uploaded])
      }
    } catch (err) {
      setBannerError(retainError(err))
    } finally {
      uploadTargets.current.delete(selectedId)
      setUploading(false)
    }
  }

  const moveDraft = (next: string) => {
    setTextForId(next, composerText)
    setAttachmentsForId(next, pendingAtts)
    setComposerText('')
    setPendingAtts(EMPTY_ATTACHMENTS)
  }
  return { moveDraft, composerText, setComposerText, draftTexts, setTextForId, attachmentsById, pendingAtts, setPendingAtts, uploading, uploadFiles, uploadTargets }
}

export function useConversationHistory(sessionKey: string, scrollRef: React.RefObject<HTMLDivElement | null>, setAtBottom: (value: boolean) => void, visible: boolean, targetId: string, sessionId?: string, isDraft = false) {
  const sessionKeyRef = useRef(sessionKey)
  sessionKeyRef.current = sessionKey
  const cursors = useRef(new Map<string, { id: string; prefix?: string }>())
  const pending = useRef(new Set<string>())
  const [messages, setMessages, , setMessagesForId] = useConversationState(sessionKey, EMPTY_HISTORY)
  const [historyRefresh, setHistoryRefresh] = useState(0)
  const [historyReady, setHistoryReady, , setHistoryReadyForId] = useConversationState(sessionKey, false)
  const [hasEarlier, setHasEarlier, , setHasEarlierForId] = useConversationState(sessionKey, false)
  const [earlierUsage, setEarlierUsage, , setEarlierUsageForId] = useConversationState<SessionUsage | undefined>(sessionKey, undefined)
  const [loadingEarlier, setLoadingEarlier, , setLoadingEarlierForId] = useConversationState(sessionKey, false)
  const [historyError, setHistoryError, , setHistoryErrorForId] = useConversationState<Error | string>(sessionKey, '')
  const [compaction, setCompaction, , setCompactionForId] = useConversationState<CompactionSummary | null>(sessionKey, null)
  const loadSeqRef = useRef(new Map<string, number>())
  const scrollAnchor = useRef<{ id: string; element: Element; top: number } | null>(null)
  const loadMessages = useCallback(async (requestedTarget: string, beforeSeq?: number) => {
    if (!targetId || isDraft || requestedTarget !== targetId) return
    const seq = (loadSeqRef.current.get(sessionKey) ?? 0) + 1
    loadSeqRef.current.set(sessionKey, seq)
    const isCurrent = () => loadSeqRef.current.get(sessionKey) === seq
    pending.current.add(sessionKey)
    setHistoryErrorForId(sessionKey, '')
    setLoadingEarlierForId(sessionKey, beforeSeq !== undefined)
    try {
      const cursor = cursors.current.get(sessionKey)
      const res = await ceteApi.getMessages(targetId, 100, beforeSeq, cursor?.id, cursor?.prefix, sessionId)
      if (!isCurrent()) return
      if (res.reset) cursors.current.delete(sessionKey)
      if (res.reset || beforeSeq === undefined) {
        const latest = res.messages.at(-1)
        if (latest) cursors.current.set(sessionKey, { id: latest.id, prefix: res.prefix })
      }
      if (!res.reset && beforeSeq !== undefined && sessionKeyRef.current === sessionKey) {
        // A folded member's anchor has no height and can move into an earlier group.
        const element = scrollRef.current?.querySelector('.cete_thread > [data-cete-message]')
          ?? scrollRef.current?.querySelector('.cete_contributions > summary')
        if (element) {
          scrollAnchor.current = { id: sessionKey, element, top: element.getBoundingClientRect().top }
          setAtBottom(false)
        }
      }
      setMessagesForId(sessionKey, previous => {
        if (res.reset) return res.messages
        if (!res.messages.length) return previous
        const byId = new Map(previous.map(message => [message.id, message]))
        for (const message of res.messages) byId.set(message.id, message)
        return [...byId.values()].sort((a, b) => a.seq - b.seq)
      })
      if (beforeSeq !== undefined || !cursor || res.reset) {
        setHasEarlierForId(sessionKey, res.hasMore)
        setEarlierUsageForId(sessionKey, res.earlierUsage)
      }
      if (res.compaction !== undefined) setCompactionForId(sessionKey, res.compaction)
      setHistoryReadyForId(sessionKey, true)
    } catch (err) {
      if (isCurrent()) setHistoryErrorForId(sessionKey, retainError(err))
    } finally {
      if (isCurrent()) {
        pending.current.delete(sessionKey)
        setLoadingEarlierForId(sessionKey, false)
      }
    }
  }, [targetId, sessionId, isDraft, sessionKey, setHistoryErrorForId, setLoadingEarlierForId, setMessagesForId, setHasEarlierForId,
    setEarlierUsageForId, setCompactionForId, setHistoryReadyForId, sessionKeyRef, scrollRef, setAtBottom])

  useEffect(() => {
    if (!visible || !targetId || !sessionKey || isDraft) return
    const sync = () => {
      if (!document.hidden && !pending.current.has(sessionKey)) void loadMessages(targetId)
    }
    sync()
    window.addEventListener('focus', sync)
    document.addEventListener('visibilitychange', sync)
    const timer = window.setInterval(sync, 15_000)
    return () => {
      window.removeEventListener('focus', sync)
      document.removeEventListener('visibilitychange', sync)
      window.clearInterval(timer)
    }
  }, [sessionKey, targetId, isDraft, visible, historyRefresh, loadMessages])

  const resetHistory = () => {
    pending.current.delete(sessionKey)
    cursors.current.delete(sessionKey)
    loadSeqRef.current.set(sessionKey, (loadSeqRef.current.get(sessionKey) ?? 0) + 1)
    setMessages(EMPTY_HISTORY)
    setHasEarlier(false)
    setEarlierUsage(undefined)
    setHistoryError('')
    setHistoryReady(true)
    setLoadingEarlier(false)
    setCompaction(null)
  }
  return { messages, setMessages, compaction, setCompaction, historyReady: isDraft || historyReady, historyError, hasEarlier, earlierUsage, loadingEarlier,
    scrollAnchor, loadMessages, resetHistory, setHistoryRefresh }
}
