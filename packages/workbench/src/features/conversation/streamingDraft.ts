import { updateThinking, type ThinkingTime } from '@cete/contracts/thinking.ts'
import type { CeteStreamEvent, ToolStep } from '@cete/contracts/types.ts'
import { appendReplyStage, rewindReplyStages, type ReplyStage } from '@cete/contracts/sessions/reply-stages.ts'

/** The model request failed temporarily and is sent again at `retryAt`. */
export interface Reconnect {
  attempt: number
  maxAttempts: number
  retryAt: number
}

/** The part of a reply that grows while it is being written. */
export interface ReplyProgress extends ThinkingTime {
  reasoning: string
  text: string
  steps: ToolStep[]
  replyStages?: ReplyStage[]
  startedAt: number
  /** When the last words arrived. Cleared once something else follows them. */
  textAt?: number
  reconnect?: Reconnect
}

/** What one stream event changes in a reply that is being written. */
export function advanceReply(reply: ReplyProgress, event: CeteStreamEvent, now = Date.now()): Partial<ReplyProgress> {
  const stages = reply.replyStages ?? []
  switch (event.type) {
    case 'reasoning-delta':
      return { reasoning: reply.reasoning + event.delta, replyStages: appendReplyStage(stages, { reasoning: event.delta }),
        reconnect: undefined, textAt: undefined, ...updateThinking(reply, true, now) }
    case 'text-delta':
      return { text: reply.text + event.delta, replyStages: appendReplyStage(stages, { text: event.delta }),
        reconnect: undefined, textAt: now, ...updateThinking(reply, false, now) }
    case 'model-retry': {
      const { notice: { attempt, maxAttempts, delayMs }, discarded } = event
      return {
        ...updateThinking(reply, false, now),
        text: reply.text.slice(0, reply.text.length - discarded.text),
        reasoning: reply.reasoning.slice(0, reply.reasoning.length - discarded.reasoning),
        replyStages: rewindReplyStages(stages, discarded),
        textAt: undefined,
        reconnect: { attempt, maxAttempts, retryAt: now + delayMs },
      }
    }
    case 'tool-call':
      return { ...updateThinking(reply, false, now), reconnect: undefined, textAt: undefined, steps: [...reply.steps, event.step],
        replyStages: appendReplyStage(stages, { callId: event.step.callId }) }
    case 'tool-result':
      return reply.steps.some(step => step.callId === event.step.callId)
        ? { steps: reply.steps.map(step => step.callId === event.step.callId ? event.step : step) }
        : { steps: [...reply.steps, event.step], replyStages: appendReplyStage(stages, { callId: event.step.callId }) }
    default:
      return {}
  }
}

/** Words arrive several times a second, so a longer gap means the model is writing something else. */
const TEXT_GAP = 1500

/**
 * What the model is doing between tool calls. Nothing arrives while it writes the arguments
 * of its next call, which can take as long as a whole file.
 */
export function modelPhase({ reasoningStartedAt, textAt }: Pick<ReplyProgress, 'reasoningStartedAt' | 'textAt'>, now: number) {
  if (reasoningStartedAt !== undefined || textAt === undefined) return 'thinking'
  return now - textAt < TEXT_GAP ? 'replying' : 'preparing'
}

/** The last finished sentence of the reasoning, or the unfinished one when there is no other. */
export function latestThought(reasoning: string): string {
  const plain = reasoning.slice(-600).replace(/[*`#>]+/g, '').replace(/^\s*(?:[-+]|\d+[.)])\s+/gm, '')
  // The cut can fall inside a sentence. What is left of it reads as a fragment.
  const sentences = plain.split(/(?<=[。！？!?；])|(?<=\.)\s|\n/).map(part => part.trim())
  if (reasoning.length > 600 && sentences.length > 1) sentences.shift()
  const open = sentences.pop() ?? ''
  const finished = /[。！？!?；.]$/.test(open) ? open : sentences.findLast(part => part.length > 1)
  return finished ?? open
}
