import { Dialog } from '../../components/ui/Dialog.tsx'
import type { PublicBotRecord } from '@cete/contracts/types.ts'
import { displayBotDescription, displayRosterName, t } from '../../i18n/index.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { avatarFor } from '../../components/avatars/avatars.tsx'

export function MemberProfile({ bot, inRoom, onClose, onDM, onMention, onEdit }: {
  bot: PublicBotRecord
  inRoom: boolean
  onClose: () => void
  onDM: () => void
  onMention?: () => void
  onEdit: (memory: boolean) => void
}) {
  const name = displayRosterName(bot)
  const description = displayBotDescription(bot)
  return <Dialog className="cete_profile" label={name} onClose={onClose}>
    <div>
      <header>{avatarFor(bot, 46, 'idle', true)}<strong>{name}</strong>
        <button type="button" className="cete_icon_btn" aria-label={t("关闭")} onClick={onClose}><Icon name="close" /></button>
      </header>
      {description && <p>{description}</p>}
      <div className="cete_workspace_actions">
        {inRoom && <button type="button" className="cete_btn cete_btn_primary" onClick={onDM}>{t("私信")}</button>}
        {onMention && <button type="button" className="cete_btn" onClick={onMention}>{t("在群里点名")}</button>}
        <button type="button" className="cete_btn" onClick={() => onEdit(true)}><Icon name="brain" size={15} />{t("智能体记忆")}</button>
        <button type="button" className="cete_btn" onClick={() => onEdit(false)}>{t("编辑")}</button>
      </div>
    </div>
  </Dialog>
}
