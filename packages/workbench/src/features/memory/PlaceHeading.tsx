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
    return <h3 id={id} className="cete_place"><Icon name="users" size={17} /><strong>{t("Used in every conversation")}</strong></h3>
  }
  const owner = bots.find(bot => bot.id === place.ownerId)
  const room = bots.find(bot => bot.id === place.roomId)
  const name = owner ? displayBotName(owner.id, owner.name) : t("Deleted")
  const stopped = place.kind === 'member' && (room?.useRoleMemory === false || !owner || !room?.memberIds.includes(owner.id))
  const session = place.session && (place.session.title || (place.session.legacy ? t("Original session") : t("New session")))
  const note = place.kind === 'session' ? session ? t("Only in this session") : t("Only in its original session")
    : place.projectId ? t("Used in this project only")
    : place.kind === 'dm' ? t("Only in direct chats")
    : place.kind === 'room' ? t("Used by everyone in this room")
    : place.kind === 'member' ? stopped ? t("Disabled in this room") : t("Only in {name}", { name: room!.name })
    : t("Used in direct chats and rooms")
  const title = <>{owner && avatarFor(owner, 20)}<strong>{name}</strong></>
  return <h3 id={id} className="cete_place">
    {owner ? <button type="button" title={t("Open memory settings for {name}", { name })} onClick={() => onOpen(owner)}>{title}</button> : title}
    {session && <strong>{session}</strong>}
    {place.projectId && <strong><Icon name="folder" size={15} />{projectLabel(projects, place.projectId)}</strong>}
    <span>{note}</span>
  </h3>
}
