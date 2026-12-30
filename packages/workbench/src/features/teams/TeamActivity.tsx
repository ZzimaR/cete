import { Notice } from '../../components/ui/Notice.tsx'
import { displayBotName, displayRosterName, t } from '../../i18n/index.ts'
import React from 'react'
import type { BotTeamActivityItem, PublicBotRecord } from '@cete/contracts/types.ts'
import { failureText } from '../attention/failure.ts'
import { ReplyEnding } from '../attention/ReplyEnding.tsx'
import { BotAvatar } from '../../components/avatars/avatars.tsx'
import { DivingIndicator, formatDuration } from '../conversation/chatParts.tsx'
import { Icon } from '../../components/ui/icons.tsx'
import { SafeMarkdown } from '../../components/markdown/markdown.tsx'
import { formatTime } from '../../components/ui/time.ts'

interface Props {
  activityLoading: boolean
  activityError: string
  selectItem: (id: string, sessionId?: string) => void
  teammateLink: (name: string, id?: string) => React.ReactNode
  loadTeamActivity: (id: string) => Promise<void>
  activeTeamActivity: { items: BotTeamActivityItem[]; total: number; hasMore: boolean } | null
  bot: PublicBotRecord
}

export function TeamActivity({
  activityLoading, activityError, selectItem, teammateLink, loadTeamActivity,
  activeTeamActivity, bot,
}: Props) {
  const items = activeTeamActivity?.items ?? []
  const botName = displayRosterName(bot)
  return (
    <div className="cete_activity_wrap" role="region" aria-label={t("Room activity for {name}", { name: botName })}>
      <div className="cete_activity_bar">
        <div className="cete_activity_note">
          <span>{t("Room activity for {name}", { name: botName })}</span>
        </div>
        <button
          type="button"
          className="cete_icon_btn" title={t("Refresh")} aria-label={activityLoading ? t("Refreshing…") : t("Refresh")}
          disabled={activityLoading}
          onClick={() => void loadTeamActivity(bot.id)}
        >
          <Icon name="refresh" size={15} />
        </button>
      </div>

      {activityError ? (
        <Notice tone="error" actions={<button type="button" className="cete_btn cete_btn_sm" onClick={() => void loadTeamActivity(bot.id)}>{t("Retry")}</button>}>
          {activityError}
        </Notice>
      ) : activityLoading && !activeTeamActivity ? (
        <div className="cete_hero"><DivingIndicator label={t("Loading room activity…")} /></div>
      ) : items.length === 0 ? (
        <div className="cete_hero cete_activity_empty">
          <Icon name="users" size={24} />
          <div className="cete_hero_title">{t("No room activity yet")}</div>
          <div className="cete_hero_desc">
            {t("Replies from {name} in rooms will appear here.", { name: botName })}
          </div>
        </div>
      ) : (
        <div className="cete_activity_list">
          {items.map((item) => {
            const failed = item.status === 'error' || item.status === 'aborted'
            const meta = [
              item.modelUsed ? item.modelUsed.split('/').pop() : '',
              item.durationMs ? formatDuration(item.durationMs) : '',
            ].filter(Boolean).join(' · ')
            const roomLabel = displayBotName(item.roomId, item.roomName)
            return (
              <article key={`${item.roomId}:${item.messageId}`} className="cete_activity_card">
                <div className="cete_activity_head">
                  <div className="cete_activity_room">
                    <BotAvatar
                      preset={item.roomAvatar}
                      seed={item.roomId}
                      color={item.roomColor}
                      letter={roomLabel.slice(0, 1).toUpperCase()}
                      size={20}
                      animate={false}
                    />
                    <span className="cete_activity_room_name">{roomLabel}</span>
                    {!item.isCurrentMember ? (
                      <span className="cete_chip" title={t("This agent is no longer a member of this room")}>{t("Former member")}</span>
                    ) : null}
                    {item.viaDm ? (
                      <span className="cete_handoff_pill" title={t("Delegated by @{name} in a room DM", { name: item.replyToBotName || t("Member") })}>
                        <Icon name="mail" size={11} strokeWidth={2} />
                        <span>{t("Private consultation · ")}{item.replyToBotName ? teammateLink(item.replyToBotName) : t("Member")}</span>
                      </span>
                    ) : item.replyToBotName ? (
                      <span className="cete_handoff_pill" title={t("Handed over by @{name}", { name: item.replyToBotName })}>
                        <Icon name="cornerDownRight" size={11} strokeWidth={2} />
                        <span>{t("Hand off")} {teammateLink(item.replyToBotName)}</span>
                      </span>
                    ) : null}
                    <span className="cete_turn_time">{formatTime(item.timestampMs)}</span>
                  </div>
                  <button
                    type="button"
                    className="cete_btn cete_btn_sm"
                    onClick={() => selectItem(item.roomId, item.sessionId)}
                    title={t("Open source room “{name}”", { name: roomLabel })}
                  >
                    <span>{t("Open")}</span>
                  </button>
                </div>
                <div className="cete_activity_body">
                  {item.text ? <SafeMarkdown text={item.text} /> : null}
                  {failed ? (
                    item.status === 'aborted' ? <ReplyEnding tone="neutral" text={t("This reply was stopped.")} />
                      : <ReplyEnding tone="error" text={failureText(item.error)} raw={item.error} />
                  ) : null}
                </div>
                {meta ? <div className="cete_activity_meta">{meta}</div> : null}
              </article>
            )
          })}
          {activeTeamActivity?.hasMore ? (
            <div className="cete_activity_more">
              {t("Showing the latest {count} of {total} messages. Open the room for earlier messages.", { count: items.length, total: activeTeamActivity.total })}
            </div>
          ) : null}
        </div>
      )}
    </div>
  )
}
