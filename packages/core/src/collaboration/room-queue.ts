import { randomUUID } from 'node:crypto'
import type { BotRecord, ReplyGroup } from '@cete/contracts/types.ts'

export interface QueuedTurn {
  bot: BotRecord
  replyTo?: { id: string; name: string }
  round: number
  objective?: string
  /** One of several members the user addressed. Each answers for their own part. */
  shared?: boolean
  /** Members of one group answer at the same time and do not see each other's replies. */
  together?: ReplyGroup
}

/** The first turns of a run. Members of one stage run at the same time. */
export function openingTurns(stages: readonly BotRecord[][]): QueuedTurn[] {
  const shared = stages.flat().length > 1
  return stages.flatMap(stage => {
    const id = `group-${randomUUID().slice(0, 10)}`
    return stage.map((bot, index) => ({
      bot, round: 1,
      ...(shared ? { shared } : {}),
      ...(stage.length > 1 ? { together: { id, index } } : {}),
    }))
  })
}

/** Take the next turn, with everyone who answers at the same time. */
export function takeTurns(queue: QueuedTurn[], turnsRemaining: number): QueuedTurn[] {
  const group = queue[0]?.together?.id
  let count = 1
  while (group && count < turnsRemaining && queue[count]?.together?.id === group) count++
  return queue.splice(0, count)
}

export function selectHandoffTargets(
  queue: readonly QueuedTurn[],
  turnsRemaining: number,
  requested: readonly BotRecord[],
): BotRecord[] {
  const slots = Math.max(0, turnsRemaining - queue.length)
  return requested.filter(bot => !queue.some(turn => turn.bot.id === bot.id)).slice(0, slots)
}

/** Only an explicit public handoff can add another turn. */
export function handoffTurns(
  current: QueuedTurn, targets: readonly BotRecord[], assignments?: ReadonlyMap<string, string>,
): QueuedTurn[] {
  const replyTo = { id: current.bot.id, name: current.bot.name }
  return targets.map(bot => ({ bot, replyTo, round: current.round + 1, objective: assignments?.get(bot.id) }))
}
