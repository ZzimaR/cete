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
    <div className="cete_activity_wrap" role="region" aria-label={t("{name} 的群聊动态", { name: botName })}>
      <div className="cete_activity_bar">
        <div className="cete_activity_note">
          <span>{t("{name} 的群聊动态", { name: botName })}</span>
        </div>
        <button
          type="button"
          className="cete_icon_btn" title={t("刷新")} aria-label={activityLoading ? t("刷新中…") : t("刷新")}
          disabled={activityLoading}
          onClick={() => void loadTeamActivity(bot.id)}
        >
          <Icon name="refresh" size={15} />
        </button>
      </div>

      {activityError ? (
        <Notice tone="error" actions={<button type="button" className="cete_btn cete_btn_sm" onClick={() => void loadTeamActivity(bot.id)}>{t("重试")}</button>}>
          {activityError}
        </Notice>
      ) : activityLoading && !activeTeamActivity ? (
        <div className="cete_hero"><DivingIndicator label={t("正在读取群聊动态…")} /></div>
      ) : items.length === 0 ? (
        <div className="cete_hero cete_activity_empty">
          <Icon name="users" size={24} />
          <div className="cete_hero_title">{t("暂无群聊动态")}</div>
          <div className="cete_hero_desc">
            {t("{name} 在群聊中发言后，回复会出现在这里。", { name: botName })}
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
                      <span className="cete_chip" title={t("该智能体已不在当前群聊成员列表中")}>{t("曾参与")}</span>
                    ) : null}
                    {item.viaDm ? (
                      <span className="cete_handoff_pill" title={t("由 @{name} 在群聊中私信委派", { name: item.replyToBotName || t("队友") })}>
                        <Icon name="mail" size={11} strokeWidth={2} />
                        <span>{t("协作私信 · ")}{item.replyToBotName ? teammateLink(item.replyToBotName) : t("队友")}</span>
                      </span>
                    ) : item.replyToBotName ? (
                      <span className="cete_handoff_pill" title={t("由 @{name} 点名接力", { name: item.replyToBotName })}>
                        <Icon name="cornerDownRight" size={11} strokeWidth={2} />
                        <span>{t("接力")} {teammateLink(item.replyToBotName)}</span>
                      </span>
                    ) : null}
                    <span className="cete_turn_time">{formatTime(item.timestampMs)}</span>
                  </div>
                  <button
                    type="button"
                    className="cete_btn cete_btn_sm"
                    onClick={() => selectItem(item.roomId, item.sessionId)}
                    title={t("打开来源群聊「{name}」", { name: roomLabel })}
                  >
                    <span>{t("打开")}</span>
                  </button>
                </div>
                <div className="cete_activity_body">
                  {item.text ? <SafeMarkdown text={item.text} /> : null}
                  {failed ? (
                    item.status === 'aborted' ? <ReplyEnding tone="neutral" text={t("这条回复已中止。")} />
                      : <ReplyEnding tone="error" text={failureText(item.error)} raw={item.error} />
                  ) : null}
                </div>
                {meta ? <div className="cete_activity_meta">{meta}</div> : null}
              </article>
            )
          })}
          {activeTeamActivity?.hasMore ? (
            <div className="cete_activity_more">
              {t("已展示最近 {count} 条（共 {total} 条），更早内容请打开对应群聊查看。", { count: items.length, total: activeTeamActivity.total })}
            </div>
          ) : null}
        </div>
      )}
    </div>
  )
}
