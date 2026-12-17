export interface ThinkingTime {
  reasoningStartedAt?: number
  thinkingMs?: number
}

// Count only reasoning segments, excluding intervening text and tool execution.
export function updateThinking(time: ThinkingTime, active: boolean, now = Date.now()): ThinkingTime {
  const start = time.reasoningStartedAt
  if (active) return { reasoningStartedAt: start ?? now, thinkingMs: time.thinkingMs }
  return {
    reasoningStartedAt: undefined,
    thinkingMs: (time.thinkingMs ?? 0) + (start === undefined ? 0 : Math.max(0, now - start)),
  }
}
