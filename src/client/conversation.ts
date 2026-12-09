import React, { useCallback, useEffect, useRef, useState } from 'react'
import type { CompactionSummary, MessageRecord, PublicAttachment } from '../shared/types.ts'
import { ceteApi } from './api.ts'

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

export function useConversationDraft(selectedId: string, activeRequests: React.RefObject<ReadonlyMap<string, unknown>>, setBannerError: (error: string) => void) {
  const [composerText, setComposerText] = useConversationState(selectedId, '')
  const [pendingAtts, setPendingAtts] = useConversationState(selectedId, EMPTY_ATTACHMENTS)
  const uploadTargets = useRef(new Set<string>())
  const [uploading, setUploading] = useConversationState(selectedId, false)
  const uploadFiles = async (files: FileList | File[]) => {
    const arr = Array.from(files)
    if (!selectedId || arr.length === 0 || uploadTargets.current.has(selectedId) || activeRequests.current.has(selectedId)) return
    uploadTargets.current.add(selectedId)
    setUploading(true)
    try {
      for (const file of arr) {
        const uploaded = await ceteApi.uploadFile(file)
        setPendingAtts(prev => [...prev, uploaded])
      }
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : String(err))
    } finally {
      uploadTargets.current.delete(selectedId)
      setUploading(false)
    }
  }

  return { composerText, setComposerText, pendingAtts, setPendingAtts, uploading, uploadFiles, uploadTargets }
}

export function useConversationHistory(selectedId: string, scrollRef: React.RefObject<HTMLDivElement | null>, setAtBottom: (value: boolean) => void, visible: boolean) {
  const selectedIdRef = useRef(selectedId)
  selectedIdRef.current = selectedId
  const cursors = useRef(new Map<string, { id: string; prefix?: string }>())
  const pending = useRef(new Set<string>())
  const [messages, setMessages, , setMessagesForId] = useConversationState(selectedId, EMPTY_HISTORY)
  const [historyRefresh, setHistoryRefresh] = useState(0)
  const [historyReady, setHistoryReady, , setHistoryReadyForId] = useConversationState(selectedId, false)
  const [hasEarlier, setHasEarlier, , setHasEarlierForId] = useConversationState(selectedId, false)
  const [loadingEarlier, setLoadingEarlier, , setLoadingEarlierForId] = useConversationState(selectedId, false)
  const [historyError, setHistoryError, , setHistoryErrorForId] = useConversationState(selectedId, '')
  const [compaction, setCompaction, , setCompactionForId] = useConversationState<CompactionSummary | null>(selectedId, null)
  const loadSeqRef = useRef(new Map<string, number>())
  const scrollAnchor = useRef<{ id: string; element: Element; top: number } | null>(null)
  const loadMessages = useCallback(async (botId: string, beforeSeq?: number) => {
    const seq = (loadSeqRef.current.get(botId) ?? 0) + 1
    loadSeqRef.current.set(botId, seq)
    const isCurrent = () => loadSeqRef.current.get(botId) === seq
    pending.current.add(botId)
    setHistoryErrorForId(botId, '')
    setLoadingEarlierForId(botId, beforeSeq !== undefined)
    try {
      const cursor = cursors.current.get(botId)
      const res = await ceteApi.getMessages(botId, 100, beforeSeq, cursor?.id, cursor?.prefix)
      if (!isCurrent()) return
      if (res.reset) cursors.current.delete(botId)
      if (res.reset || beforeSeq === undefined) {
        const latest = res.messages.at(-1)
        if (latest) cursors.current.set(botId, { id: latest.id, prefix: res.prefix })
      }
      if (!res.reset && beforeSeq !== undefined && selectedIdRef.current === botId) {
        const element = scrollRef.current?.querySelector('[data-cete-message]')
        if (element) {
          scrollAnchor.current = { id: botId, element, top: element.getBoundingClientRect().top }
          setAtBottom(false)
        }
      }
      setMessagesForId(botId, previous => {
        if (res.reset) return res.messages
        if (!res.messages.length) return previous
        const byId = new Map(previous.map(message => [message.id, message]))
        for (const message of res.messages) byId.set(message.id, message)
        return [...byId.values()].sort((a, b) => a.seq - b.seq)
      })
      if (beforeSeq !== undefined || !cursor || res.reset) setHasEarlierForId(botId, res.hasMore)
      if (res.compaction !== undefined) setCompactionForId(botId, res.compaction)
      setHistoryReadyForId(botId, true)
    } catch (err) {
      if (isCurrent()) setHistoryErrorForId(botId, err instanceof Error ? err.message : String(err))
    } finally {
      if (isCurrent()) {
        pending.current.delete(botId)
        setLoadingEarlierForId(botId, false)
      }
    }
  }, [setHistoryErrorForId, setLoadingEarlierForId, setMessagesForId, setHasEarlierForId, setHistoryReadyForId, selectedIdRef, scrollRef, setAtBottom])

  useEffect(() => {
    if (!visible || !selectedId) return
    const sync = () => {
      if (!document.hidden && !pending.current.has(selectedId)) void loadMessages(selectedId)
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
  }, [selectedId, visible, historyRefresh, loadMessages])

  const resetHistory = () => {
    pending.current.delete(selectedId)
    cursors.current.delete(selectedId)
    loadSeqRef.current.set(selectedId, (loadSeqRef.current.get(selectedId) ?? 0) + 1)
    setMessages(EMPTY_HISTORY)
    setHasEarlier(false)
    setHistoryError('')
    setHistoryReady(true)
    setLoadingEarlier(false)
    setCompaction(null)
  }
  return { messages, setMessages, compaction, setCompaction, historyReady, historyError, hasEarlier, loadingEarlier,
    scrollAnchor, loadMessages, resetHistory, setHistoryRefresh }
}
