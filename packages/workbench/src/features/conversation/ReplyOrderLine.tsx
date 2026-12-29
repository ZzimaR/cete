import { extractExplicitRoomMentions } from '@cete/contracts/mentions.ts'
import { maskQuotedText, planSpeakers, type ReplyOrder } from '@cete/contracts/speaker-plan.ts'
import type { PublicBotRecord, RoomMode } from '@cete/contracts/types.ts'
import { displayBotName, getLocale, t } from '../../i18n/index.ts'
import { Icon } from '../../components/ui/icons.tsx'

export interface ChosenOrder {
  value: ReplyOrder
  /** The choice belongs to these members. Mentioning someone else starts over. */
  members: string
}

export function mentionKey(text: string, members: PublicBotRecord[]): string {
  return extractExplicitRoomMentions(maskQuotedText(text), members).map(member => member.id).join()
}

export function chosenOrder(text: string, members: PublicBotRecord[], chosen?: ChosenOrder): ReplyOrder | undefined {
  return chosen && chosen.members === mentionKey(text, members) ? chosen.value : undefined
}

/** Says who will answer, and in what order, before the message is sent. */
export function ReplyOrderLine({ text, members, roomMode, chosen, onChoose }: {
  text: string; members: PublicBotRecord[]; roomMode: RoomMode; chosen?: ChosenOrder; onChoose: (order: ChosenOrder) => void
}) {
  const key = mentionKey(text, members)
  if (!key.includes(',')) return null
  const stages = planSpeakers(text, members, chosenOrder(text, members, chosen))
  if (!stages.length) return null
  const names = (stage: PublicBotRecord[]) => new Intl.ListFormat(getLocale() === 'zh' ? 'zh-CN' : 'en', { type: 'conjunction' })
    .format(stage.map(member => displayBotName(member.id, member.name)))
  const together = stages.length === 1
  const only = together && stages[0]!.length === 1
  const canChange = !only || (planSpeakers(text, members, 'together')[0]?.length ?? 0) > 1
  const plan = only ? t("只有 {name} 会回复", { name: names(stages[0]!) })
    : !together ? t("依次回复：{order}", { order: stages.map(names).join(' → ') })
      : roomMode === 'roundtable' ? t("{names} 先同时回复，再轮流讨论", { names: names(stages[0]!) })
        : t("{names} 会同时回复", { names: names(stages[0]!) })
  const next: ReplyOrder = together && !only ? 'in-order' : 'together'
  return (
    <div className="cete_review_roles cete_reply_order">
      <Icon name={together ? 'users' : 'arrowRight'} size={13} />
      <span role="status">{plan}</span>
      {canChange && <button type="button" className="cete_text_action" onClick={() => onChoose({ value: next, members: key })}>
        {only ? t("让点名的成员都回复") : together ? t("改为依次回复") : t("改为同时回复")}
      </button>}
    </div>
  )
}
