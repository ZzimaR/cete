import { useCallback, useEffect, useRef, useState } from 'react'
import type { MemoryRecord } from '@cete/contracts/types.ts'
import { ceteApi } from '../../api/index.ts'

export function usePendingSuggestions(activeId: string, sessionId?: string) {
  const scope = sessionId ?? activeId
  const [result, setResult] = useState<{ id: string; memories: MemoryRecord[]; sessionScoped?: boolean; savedSources?: string[]; indexedSource?: string }>()
  const refresh = useRef<(id: string) => void>(() => {})

  useEffect(() => {
    if (!activeId) return
    let timer: ReturnType<typeof setTimeout> | undefined
    let generation = 0

    async function load(attempt: number) {
      const request = ++generation
      clearTimeout(timer)
      try {
        const res = await ceteApi.listMemories({ status: 'pending', sourceConversationId: activeId, sourceSessionId: sessionId, limit: 5 })
        if (request !== generation) return
        setResult({ id: scope, sessionScoped: res.sessionScoped, savedSources: res.savedSources, indexedSource: res.indexedSource, memories: res.memories.filter(m => m.sourceSessionId === sessionId) })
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
  }, [activeId, scope, sessionId])

  const refreshPendingSuggestions = useCallback((id: string) => refresh.current(id), [])
  return {
    indexedSource: result?.id === scope ? result.indexedSource : undefined,
    sessionScoped: result?.id === scope ? result.sessionScoped : undefined,
    savedSources: result?.id === scope ? result.savedSources : undefined,
    pendingSuggestions: result?.id === scope ? result.memories : [],
    refreshPendingSuggestions,
  }
}
