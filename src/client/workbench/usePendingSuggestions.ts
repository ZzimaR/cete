import { useCallback, useEffect, useRef, useState } from 'react'
import type { MemoryRecord } from '../../shared/types.ts'
import { ceteApi } from '../api.ts'

export function usePendingSuggestions(activeId: string) {
  const [result, setResult] = useState<{ id: string; memories: MemoryRecord[] }>()
  const refresh = useRef<(id: string) => void>(() => {})

  useEffect(() => {
    if (!activeId) return
    let timer: ReturnType<typeof setTimeout> | undefined
    let generation = 0

    async function load(attempt: number) {
      const request = ++generation
      clearTimeout(timer)
      try {
        const res = await ceteApi.listMemories({ status: 'pending', sourceConversationId: activeId, limit: 5 })
        if (request !== generation) return
        setResult({ id: activeId, memories: res.memories })
        // Allow 48 seconds for background extraction (45-second backend timeout).
        if (res.extracting && attempt < 32) {
          timer = setTimeout(() => void load(attempt + 1), 1500)
        }
      } catch {
        // Keep the last successful suggestions on transient errors.
      }
    }

    refresh.current = id => {
      if (id === activeId) void load(0)
    }
    void load(0)
    return () => {
      generation++
      clearTimeout(timer)
      refresh.current = () => {}
    }
  }, [activeId])

  const refreshPendingSuggestions = useCallback((id: string) => refresh.current(id), [])
  return {
    pendingSuggestions: result?.id === activeId ? result.memories : [],
    refreshPendingSuggestions,
  }
}
