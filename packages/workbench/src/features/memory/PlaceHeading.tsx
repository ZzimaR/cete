import type { PublicBotRecord } from '@cete/contracts/types.ts'
import { displayBotName, t } from '../../i18n/index.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { avatarFor } from '../../components/avatars/avatars.tsx'
import type { ProjectRecord } from '@cete/contracts/projects.ts'
import { projectLabel } from '../workspace/projects.ts'
import type { Place } from './places.ts'

export function PlaceHeading({ id, place, bots, projects, onOpen }: {
  id: string
  place: Place
  bots: PublicBotRecord[]
  projects: ProjectRecord[]
  onOpen: (bot: PublicBotRecord) => void
}) {
  if (place.kind === 'everyone') {
    return <h3 id={id} className="cete_place"><Icon name="users" size={17} /><strong>{t("所有对话都会用到")}</strong></h3>
  }
  const owner = bots.find(bot => bot.id === place.ownerId)
  const room = bots.find(bot => bot.id === place.roomId)
  const name = owner ? displayBotName(owner.id, owner.name) : t("已删除")
  const stopped = place.kind === 'member' && (room?.useRoleMemory === false || !owner || !room?.memberIds.includes(owner.id))
  const session = place.session && (place.session.title || (place.session.legacy ? t("原有会话") : t("新会话")))
  const note = place.kind === 'session' ? session ? t("只在这个会话里用") : t("只在原来的会话里用")
    : place.projectId ? t("只在这个项目里用")
    : place.kind === 'dm' ? t("只在单聊里用")
    : place.kind === 'room' ? t("群里的成员都会用到")
    : place.kind === 'member' ? stopped ? t("本群已停用") : t("只在「{name}」里用", { name: room!.name })
    : t("单聊和群聊都会用到")
  const title = <>{owner && avatarFor(owner, 20)}<strong>{name}</strong></>
  return <h3 id={id} className="cete_place">
    {owner ? <button type="button" title={t("打开{name}的记忆设置", { name })} onClick={() => onOpen(owner)}>{title}</button> : title}
    {session && <strong>{session}</strong>}
    {place.projectId && <strong><Icon name="folder" size={15} />{projectLabel(projects, place.projectId)}</strong>}
    <span>{note}</span>
  </h3>
}
