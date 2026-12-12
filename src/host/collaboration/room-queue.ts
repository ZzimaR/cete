import type { BotRecord, RoomMode } from '../../shared/types.ts'

export interface QueuedTurn {
  bot: BotRecord
  replyTo?: { id: string; name: string }
  round: number
  isSynthesis?: boolean
  objective?: string
}

export type RoomTurnOutcome =
  | { kind: 'reply'; handoffs: readonly BotRecord[]; assignments?: ReadonlyMap<string, string> }
  | { kind: 'error' }
  | { kind: 'pass' }

export function selectHandoffTargets(
  mode: RoomMode,
  queue: readonly QueuedTurn[],
  turnsRemaining: number,
  requested: readonly BotRecord[],
): BotRecord[] {
  const slots = Math.max(0, turnsRemaining - queue.length - (mode === 'coordinator' ? 1 : 0))
  return requested.filter(bot => !queue.some(turn => turn.bot.id === bot.id)).slice(0, slots)
}

export function planRoomContinuation(input: {
  mode: RoomMode
  current: QueuedTurn
  queue: readonly QueuedTurn[]
  initialSpeakers: readonly BotRecord[]
  turnsRemaining: number
  coordinator?: BotRecord
  pendingSynthesis: boolean
  outcome: RoomTurnOutcome
}): { added: QueuedTurn[]; pendingSynthesis: boolean } {
  const { mode, current, queue, initialSpeakers, turnsRemaining, coordinator, pendingSynthesis, outcome } = input
  if (turnsRemaining <= 0) return { added: [], pendingSynthesis }

  const round = current.round + 1
  const replyTo = { id: current.bot.id, name: current.bot.name }
  if (outcome.kind === 'reply' && outcome.handoffs.length) {
    return {
      added: outcome.handoffs.map(bot => ({ bot, replyTo, round, objective: outcome.assignments?.get(bot.id) })),
      pendingSynthesis: pendingSynthesis || mode === 'coordinator',
    }
  }
  if (!queue.length && mode === 'coordinator' && coordinator && current.bot.id !== coordinator.id && pendingSynthesis) {
    return { added: [{ bot: coordinator, replyTo, round, isSynthesis: true }], pendingSynthesis: false }
  }
  if (!queue.length && mode === 'roundtable' && outcome.kind !== 'error' && initialSpeakers.length > 1) {
    return { added: initialSpeakers.slice(0, turnsRemaining).map(bot => ({ bot, round })), pendingSynthesis }
  }
  return { added: [], pendingSynthesis }
}
