import { useEffect, useRef } from 'react'
import type { PublicBotRecord } from '../../shared/types.ts'
import { t } from '../i18n.ts'
import { Icon } from '../icons.tsx'
import { avatarFor } from './display.tsx'

export function MemberProfile({ bot, inRoom, onClose, onDM, onMention, onEdit }: {
  bot: PublicBotRecord
  inRoom: boolean
  onClose: () => void
  onDM: () => void
  onMention?: () => void
  onEdit: (memory: boolean) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])
  return <dialog className="cete_profile" ref={dialog} aria-label={bot.name}
    onCancel={onClose} onClick={event => { if (event.target === event.currentTarget) onClose() }}>
    <div>
      <header>{avatarFor(bot, 46, 'idle', true)}<strong>{bot.name}</strong>
        <button type="button" className="cete_icon_btn" aria-label={t("关闭")} onClick={onClose}><Icon name="close" /></button>
      </header>
      {bot.description && <p>{bot.description}</p>}
      <div className="cete_workspace_actions">
        {inRoom && <button type="button" className="cete_btn cete_btn_primary" onClick={onDM}>{t("私信")}</button>}
        {onMention && <button type="button" className="cete_btn" onClick={onMention}>{t("在群里点名")}</button>}
        <button type="button" className="cete_btn" onClick={() => onEdit(true)}><Icon name="brain" size={15} />{t("角色记忆")}</button>
        <button type="button" className="cete_btn" onClick={() => onEdit(false)}>{t("编辑")}</button>
      </div>
    </div>
  </dialog>
}
