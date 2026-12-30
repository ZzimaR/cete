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
  const plan = only ? t("Only {name} will reply", { name: names(stages[0]!) })
    : !together ? t("Replying in order: {order}", { order: stages.map(names).join(' → ') })
      : roomMode === 'roundtable' ? t("{names} will reply at the same time, then discuss in turn", { names: names(stages[0]!) })
        : t("{names} will reply at the same time", { names: names(stages[0]!) })
  const next: ReplyOrder = together && !only ? 'in-order' : 'together'
  return (
    <div className="cete_review_roles cete_reply_order">
      <Icon name={together ? 'users' : 'arrowRight'} size={13} />
      <span role="status">{plan}</span>
      {canChange && <button type="button" className="cete_text_action" onClick={() => onChoose({ value: next, members: key })}>
        {only ? t("Have everyone mentioned reply") : together ? t("Reply in order instead") : t("Reply at the same time instead")}
      </button>}
    </div>
  )
}
