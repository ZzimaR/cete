import { t } from './i18n.ts'
import type { PublicBotRecord } from '../shared/types.ts'
import { BotAvatar, type AvatarState } from './avatars.tsx'
import { Icon } from './icons.tsx'

type Queue = { currentBotId: string; queuedBotIds: string[]; turnIndex: number; maxTurns: number }
type Props = {
  stopping: boolean
  queue: Queue | null
  run: { phase: AvatarState; label: string; waiting?: boolean; recovering?: boolean }
  bots: ReadonlyMap<string, PublicBotRecord>
  onStop: () => void
}

export function RelayRibbon({ queue, run, bots, onStop, stopping }: Props) {
  const current = queue && bots.get(queue.currentBotId)
  const waiting = (queue?.queuedBotIds ?? []).map(id => bots.get(id)).filter((bot): bot is PublicBotRecord => !!bot)
  return (
    <div className="cete_relay_ribbon" data-waiting={run.waiting || stopping}>
      <div className="cete_relay_chain">
        {queue && current && !run.waiting ? (
          <span className="cete_relay_active cete_relay_handoff" key={queue.turnIndex + ':' + current.id} aria-live="polite">
            <span className="cete_relay_pulse" aria-hidden="true" />
            <BotAvatar preset={current.avatarPreset} seed={current.id} color={current.avatarColor} letter={current.avatarEmoji} size={20} state={run.phase} animate />
            <strong>{current.name}</strong>
            <span className="cete_relay_phase">{run.label}</span>
          </span>
        ) : <span role="status" className="cete_relay_active"><span className="cete_relay_pulse" />{run.label}</span>}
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
        {queue && <span className="cete_relay_counter">{t("第 {current} 次发言 · 上限 {total}", { current: queue.turnIndex, total: queue.maxTurns })}</span>}
        {!run.recovering && (
          <button type="button" className="cete_relay_stop" onClick={onStop} disabled={stopping} title={t("停止")}>
            <Icon name="stop" size={11} />{stopping ? t("正在停止…") : t("停止本轮")}
          </button>
        )}
      </div>
    </div>
  )
}
