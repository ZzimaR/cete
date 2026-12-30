import { displayRosterName, t } from '../../i18n/index.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { avatarFor } from '../../components/avatars/avatars.tsx'
import type { MemoryScope, PublicBotRecord } from '@cete/contracts/types.ts'

export function audienceText(scope: MemoryScope, target?: PublicBotRecord, dmOnly = true) {
  if (scope === 'user') return t("All agents can use this, including members of rooms.")
  if (!target) return t("Choose an agent or room first.")
  const name = displayRosterName(target)
  if (scope === 'room') return t("Only members of {name} can use this, within that room.", { name })
  return dmOnly ? t("Only used in your DM with {name}.", { name })
    : t("{name} can use this in DMs, rooms and when answering other agents.", { name })
}

export function MemoryStart({ bot, room, onUse }: {
  bot?: PublicBotRecord
  room?: PublicBotRecord
  onUse: (scope: MemoryScope, text: string) => void
}) {
  const examples = [
    { scope: 'user', title: t("Response style"), example: t("Lead with the conclusion, then list decisions I need to make."), target: undefined },
    { scope: 'bot', title: t("DM habit"), example: t("Ask about my most important progress before drafting my weekly report."), target: bot },
    { scope: 'room', title: t("Room agreement"), example: t("Include test results and open issues with each delivery."), target: room },
  ] as const
  return <section className="cete_memory_start">
    <strong>{t("Who should remember this next time?")}</strong>
    <p className="cete_hint">{t("Choose an example, edit it and save when ready. You can also select Save as memory under any reply.")}</p>
    <div className="cete_example_list">
      {examples.map(({ scope, title, example, target }) => (scope === 'user' || target) &&
        <button key={scope} type="button" onClick={() => onUse(scope, example)}>
          {target ? avatarFor(target, 28) : <Icon name="users" size={20} />}
          <span><b>{title} · {target ? displayRosterName(target) : t("All agents")}</b><span>{example}</span></span>
          <Icon name="chevronRight" size={15} />
        </button>)}
    </div>
  </section>
}
