/** Work followed by words for the user. New work after those words starts another stage. */
export interface ReplyStage {
  reasoning: string
  text: string
  calls: string[]
}

type ReplyDelta = { text: string } | { reasoning: string } | { callId: string }

export function isReplyStage(value: unknown): value is ReplyStage {
  if (!value || typeof value !== 'object') return false
  const stage = value as Partial<ReplyStage>
  return typeof stage.text === 'string' && typeof stage.reasoning === 'string' && Array.isArray(stage.calls)
}

export function appendReplyStage(stages: readonly ReplyStage[], delta: ReplyDelta): ReplyStage[] {
  const last = stages.at(-1)
  const extend = last && ('text' in delta || !last.text.trim())
  const stage = extend ? last : { reasoning: '', text: '', calls: [] }
  const next = 'text' in delta ? { ...stage, text: stage.text + delta.text }
    : 'reasoning' in delta ? { ...stage, reasoning: stage.reasoning + delta.reasoning }
      : { ...stage, calls: [...stage.calls, delta.callId] }
  return [...(extend ? stages.slice(0, -1) : stages), next]
}

/** A retry discards suffixes of the two text streams. Recorded tool calls stay in place. */
export function rewindReplyStages(stages: readonly ReplyStage[], discarded: { text: number; reasoning: number }): ReplyStage[] {
  if (!discarded.text && !discarded.reasoning) return [...stages]
  let { text, reasoning } = discarded
  const kept = stages.map(stage => ({ ...stage }))
  for (let i = kept.length - 1; i >= 0 && (text || reasoning); i--) {
    const stage = kept[i]!
    const lostText = Math.min(text, stage.text.length)
    const lostReasoning = Math.min(reasoning, stage.reasoning.length)
    stage.text = stage.text.slice(0, stage.text.length - lostText)
    stage.reasoning = stage.reasoning.slice(0, stage.reasoning.length - lostReasoning)
    text -= lostText
    reasoning -= lostReasoning
  }
  const merged: ReplyStage[] = []
  for (const stage of kept) {
    if (!stage.text && !stage.reasoning && !stage.calls.length) continue
    const last = merged.at(-1)
    if (last && !last.text.trim()) {
      last.reasoning += stage.reasoning
      last.text += stage.text
      last.calls = [...last.calls, ...stage.calls]
    } else if (last && !stage.reasoning && !stage.calls.length) {
      last.text += stage.text
    } else merged.push(stage)
  }
  return merged
}
