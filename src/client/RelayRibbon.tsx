import { t } from './i18n.ts'
import type { PublicBotRecord } from '../shared/types.ts'
import { BotAvatar, type AvatarState } from './avatars.tsx'
import { Icon } from './icons.tsx'

type Queue = { currentBotId: string; queuedBotIds: string[]; turnIndex: number; maxTurns: number }
type Props = {
  queue: Queue
  run: { phase: AvatarState; label: string; waiting?: boolean } | null
  bots: ReadonlyMap<string, PublicBotRecord>
  onStop: () => void
}

export function RelayRibbon({ queue, run, bots, onStop }: Props) {
  const current = bots.get(queue.currentBotId)
  const waiting = queue.queuedBotIds.map(id => bots.get(id)).filter((bot): bot is PublicBotRecord => !!bot)
  return (
    <div className="cete_relay_ribbon">
      <div className="cete_relay_chain">
        {current ? (
          <span className="cete_relay_active cete_relay_handoff" key={queue.turnIndex + ':' + current.id} aria-live="polite">
            <span className="cete_relay_pulse" aria-hidden="true" />
            <BotAvatar preset={current.avatarPreset} seed={current.id} color={current.avatarColor} letter={current.avatarEmoji} size={20} state={run?.waiting ? 'waiting' : run?.phase ?? 'thinking'} animate />
            <strong>{current.name}</strong>
            <span className="cete_relay_phase">{run?.label ?? t("发言中…")}</span>
          </span>
        ) : null}
        {waiting.length ? (
          <>
            <Icon name="arrowRight" size={12} className="cete_relay_sep" />
            <span className="cete_relay_queue">
              <span className="cete_relay_next_label">{t("待接力")}</span>
              {waiting.slice(0, 4).map(bot => (
                <span className="cete_relay_queued_chip" key={bot.id}>
                  <BotAvatar preset={bot.avatarPreset} seed={bot.id} color={bot.avatarColor} letter={bot.avatarEmoji} size={18} state="idle" />
                  <span>{bot.name}</span>
                </span>
              ))}
              {waiting.length > 4 ? <span className="cete_relay_more">+{waiting.length - 4}</span> : null}
            </span>
          </>
        ) : null}
      </div>
      <div className="cete_relay_meta">
        <span className="cete_relay_counter">{t("第 {current} / {total} 次", { current: queue.turnIndex, total: queue.maxTurns })}</span>
        <button type="button" className="cete_relay_stop" onClick={onStop} title={t("停止讨论")}><Icon name="stop" size={11} /> {t("停止")}</button>
      </div>
    </div>
  )
}
