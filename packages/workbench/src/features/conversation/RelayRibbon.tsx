import { displayRosterName, t } from '../../i18n/index.ts'
import type { PublicBotRecord } from '@cete/contracts/types.ts'
import { BotAvatar } from '../../components/avatars/avatars.tsx'
import { Icon } from '../../components/ui/icons.tsx'
import type { RunState } from './speakers.ts'

type Queue = { currentBotId: string; activeBotIds?: string[]; queuedBotIds: string[]; turnIndex: number; maxTurns: number }
type Props = {
  stopping: boolean
  queue: Queue | null
  run: RunState
  waitingHere: (botId?: string) => boolean
  bots: ReadonlyMap<string, PublicBotRecord>
}

export function RelayRibbon({ queue, run, bots, stopping, waitingHere }: Props) {
  const active = queue ? (queue.activeBotIds ?? [queue.currentBotId]).map(id => bots.get(id)).filter((bot): bot is PublicBotRecord => !!bot) : []
  const stateOf = (id: string) => waitingHere(id) ? { phase: 'waiting' as const, label: t("Needs your approval") } : run.speakers?.get(id) ?? run
  const waiting = (queue?.queuedBotIds ?? []).map(id => bots.get(id)).filter((bot): bot is PublicBotRecord => !!bot)
  return (
    <div className="cete_relay_ribbon" data-waiting={run.waiting || stopping}>
      <div className="cete_relay_chain">
        {queue && active.length && (!run.waiting || active.some(bot => waitingHere(bot.id))) ? active.map(bot => {
          const { phase, label } = stateOf(bot.id)
          return (
            <span className="cete_relay_active cete_relay_handoff" key={queue.turnIndex + ':' + bot.id} aria-live="polite">
              <span className="cete_relay_pulse" aria-hidden="true" />
              <BotAvatar preset={bot.avatarPreset} seed={bot.id} color={bot.avatarColor} letter={bot.avatarEmoji ? t(bot.avatarEmoji) : bot.avatarEmoji} size={20} state={phase} animate />
              <strong>{displayRosterName(bot)}</strong>
              <span className="cete_relay_phase">{label}</span>
            </span>
          )
        }) : <span role="status" className="cete_relay_active"><span className="cete_relay_pulse" />{run.label}</span>}
        {waiting.length ? (
          <>
            <Icon name="arrowRight" size={12} className="cete_relay_sep" />
            <span className="cete_relay_queue">
              <span className="cete_relay_next_label">{t("Up next")}</span>
              {waiting.slice(0, 4).map(bot => (
                <span className="cete_relay_queued_chip" key={bot.id}>
                  <BotAvatar preset={bot.avatarPreset} seed={bot.id} color={bot.avatarColor} letter={bot.avatarEmoji ? t(bot.avatarEmoji) : bot.avatarEmoji} size={18} state="idle" />
                  <span>{displayRosterName(bot)}</span>
                </span>
              ))}
              {waiting.length > 4 ? <span className="cete_relay_more">+{waiting.length - 4}</span> : null}
            </span>
          </>
        ) : null}
      </div>
      <div className="cete_relay_meta">
        {queue && <span className="cete_relay_counter">{t("Turn {current} · Limit {total}", { current: queue.turnIndex, total: queue.maxTurns })}</span>}
        {stopping && <span role="status">{t("Stopping…")}</span>}
      </div>
    </div>
  )
}
