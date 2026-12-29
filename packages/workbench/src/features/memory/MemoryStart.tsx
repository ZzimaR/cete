import { displayBotName, t } from '../../i18n/index.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { avatarFor } from '../../components/avatars/avatars.tsx'
import type { MemoryScope, PublicBotRecord } from '@cete/contracts/types.ts'

export function audienceText(scope: MemoryScope, target?: PublicBotRecord, dmOnly = true) {
  if (scope === 'user') return t("所有智能体都可以参考，包括群聊中的成员。")
  if (!target) return t("先选择保存到哪个智能体或群聊。")
  const name = displayBotName(target.id, target.name)
  if (scope === 'room') return t("仅「{name}」的成员在这个群里可以参考。", { name })
  return dmOnly ? t("只在你和「{name}」的单聊中使用。", { name })
    : t("「{name}」在单聊、群聊和回答其他智能体时都可以参考。", { name })
}

export function MemoryStart({ bot, room, onUse }: {
  bot?: PublicBotRecord
  room?: PublicBotRecord
  onUse: (scope: MemoryScope, text: string) => void
}) {
  const examples = [
    { scope: 'user', title: t("回复偏好"), example: t("回复先给结论，再列出需要我决定的事项。"), target: undefined },
    { scope: 'bot', title: t("单聊习惯"), example: t("帮我写周报时，先问这周最重要的进展。"), target: bot },
    { scope: 'room', title: t("群聊约定"), example: t("交付前附上测试结果和仍未解决的问题。"), target: room },
  ] as const
  return <section className="cete_memory_start">
    <strong>{t("下次聊到这件事，想让谁记得？")}</strong>
    <p className="cete_hint">{t("选一个例子改成自己的话，点保存后才会记住。也可以在消息下选择「保存为记忆」。")}</p>
    <div className="cete_example_list">
      {examples.map(({ scope, title, example, target }) => (scope === 'user' || target) &&
        <button key={scope} type="button" onClick={() => onUse(scope, example)}>
          {target ? avatarFor(target, 28) : <Icon name="users" size={20} />}
          <span><b>{title} · {target ? displayBotName(target.id, target.name) : t("全部智能体")}</b><span>{example}</span></span>
          <Icon name="chevronRight" size={15} />
        </button>)}
    </div>
  </section>
}
