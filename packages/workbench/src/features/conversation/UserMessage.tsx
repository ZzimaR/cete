import { BranchButton } from './chatParts.tsx'
import { displayBotName, displayQuotePreview, displayQuoteSender, displayRosterName, t } from '../../i18n/index.ts'
import React from 'react'
import type { MessageRecord, PublicBotRecord, SkillRecord } from '@cete/contracts/types.ts'
import { quotesOf } from '@cete/contracts/quote.ts'
import { MentionText } from '../../components/markdown/markdown.tsx'
import { BotAvatar } from '../../components/avatars/avatars.tsx'
import { FileIcon } from '../../components/ui/FileIcon.tsx'
import { Icon } from '../../components/ui/icons.tsx'
import { formatTime } from '../../components/ui/time.ts'

export type MessageEdit = { id: string; text: string; explicitSkillIds?: string[] }

interface Props {
  msg: MessageRecord
  botById: ReadonlyMap<string, PublicBotRecord>
  editingMsg: MessageEdit | null
  setEditingMsg: React.Dispatch<React.SetStateAction<MessageEdit | null>>
  skills: SkillRecord[]
  selectItem: (id: string) => void
  setLightboxUrl: (url: string) => void
  sending: boolean
  onBranch?: () => void
  onReply?: () => void
  onJumpToMessage?: (messageId: string) => void
  handleEditResend: () => Promise<void>
  handleDeleteMessage: (id: string) => Promise<void>
}

export function UserMessage({
  msg, botById, editingMsg, setEditingMsg, skills, selectItem, setLightboxUrl, sending,
  onBranch, onReply, onJumpToMessage, handleEditResend, handleDeleteMessage,
}: Props) {
  if (msg.finishedCommand) {
    const { command, exitCode } = msg.finishedCommand
    return <div data-cete-message={msg.id} className="cete_turn cete_command_end" data-role="notice">
      <Icon name="terminal" size={13} />
      <span>{exitCode === 0 ? t("Background command finished") : exitCode === undefined ? t("Background command was interrupted") : t("Background command failed with exit code {code}", { code: exitCode })}</span>
      <code title={command}>{command}</code>
      <span className="cete_turn_time">{formatTime(msg.timestampMs)}</span>
    </div>
  }
  if (msg.dmFromBotName) {
    const fromBot = msg.dmFromBotId ? botById.get(msg.dmFromBotId) : undefined
    const fromName = displayBotName(msg.dmFromBotId, msg.dmFromBotName, fromBot)
    return (
      <div data-cete-message={msg.id} className="cete_turn cete_dm_incoming" data-role="dm">
        <div className="cete_dm_in_card">
          <div className="cete_dm_in_head">
            <BotAvatar
              preset={fromBot ? fromBot.avatarPreset : msg.dmFromAvatar}
              seed={msg.dmFromBotId || msg.dmFromBotName}
              color={fromBot?.avatarColor || msg.dmFromColor}
              letter={fromName.slice(0, 1).toUpperCase()}
              size={18}
              animate={false}
            />
            <Icon name="mail" size={12} />
            <span className="cete_dm_in_from">{t("From agent")} <strong>{fromName}</strong> {t("DM")}</span>
            <span className="cete_turn_time">{formatTime(msg.timestampMs)}</span>
            {fromBot ? (
              <button
                type="button"
                className="cete_dm_jump"
                onClick={() => selectItem(fromBot.id)}
                title={t("Switch to {name}", { name: displayRosterName(fromBot) })}
              >
                {t("chat::View session")} <Icon name="arrowRight" size={11} />
              </button>
            ) : null}
          </div>
          {msg.text ? <div className="cete_dm_in_text"><MentionText text={msg.text} /></div> : null}
        </div>
      </div>
    )
  }
  const isEditing = editingMsg?.id === msg.id
  return (
    <div data-cete-message={msg.id} className="cete_turn" data-role="user">
      {!isEditing && quotesOf(msg).map(quote => {
        const preview = displayQuotePreview(quote)
        const senderName = displayQuoteSender(quote, quote.senderId ? botById.get(quote.senderId) : undefined)
        return (
        <button
          type="button"
          key={quote.messageId + quote.preview}
          className="cete_quote_card"
          title={t("Jump to original message · {name}: {preview}", { name: senderName, preview })}
          onClick={() => onJumpToMessage?.(quote.messageId)}
        >
          <span className="cete_quote_card_icon" aria-hidden="true"><Icon name="quote" size={13} /></span>
          <span className="cete_quote_card_who">{senderName}</span>
          <span className="cete_quote_card_body">{preview}</span>
        </button>
        )
      })}
      <div className="cete_user_bubble">
        {isEditing ? (
          <div className="cete_edit_inline">
            {editingMsg.explicitSkillIds && editingMsg.explicitSkillIds.length > 0 ? (
              <div className="cete_att_list" style={{ marginBottom: 6 }}>
                {editingMsg.explicitSkillIds.map(sid => {
                  const sk = skills.find(s => s.id === sid)
                  return (
                    <span key={sid} className="cete_skill_tag">
                      <Icon name="sparkle" size={12} />
                      <span>{sk?.name ?? sid}</span>
                      <button
                        type="button"
                        className="cete_icon_btn cete_icon_btn_xs"
                        onClick={() => setEditingMsg(prev => prev ? {
                          ...prev,
                          explicitSkillIds: (prev.explicitSkillIds ?? []).filter(x => x !== sid),
                        } : null)}
                      >
                        <Icon name="close" size={11} />
                      </button>
                    </span>
                  )
                })}
              </div>
            ) : null}
            <textarea
              className="cete_textarea"
              aria-label={t("Edit message")}
              rows={2}
              value={editingMsg.text}
              onChange={e => setEditingMsg({ ...editingMsg, text: e.target.value })}
              onKeyDown={e => {
                if (e.nativeEvent.isComposing) return
                if (e.key === 'Escape') {
                  e.stopPropagation()
                  setEditingMsg(null)
                }
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && editingMsg.text.trim() && !sending) {
                  e.preventDefault()
                  void handleEditResend()
                }
              }}
              autoFocus
            />
            <div className="cete_edit_inline_acts">
              <button type="button" className="cete_btn" onClick={() => setEditingMsg(null)}>{t("Cancel")}</button>
              <button type="button" className="cete_btn cete_btn_primary" disabled={!editingMsg.text.trim() || sending} onClick={() => void handleEditResend()}>{t("Save and resend")}</button>
            </div>
          </div>
        ) : (
          <>
            {msg.explicitSkillIds && msg.explicitSkillIds.length > 0 ? (
              <div className="cete_att_list" style={{ marginBottom: 4 }}>
                {msg.explicitSkillIds.map(sid => {
                  const sk = skills.find(s => s.id === sid)
                  return (
                    <span key={sid} className="cete_skill_tag">
                      <Icon name="sparkle" size={11} />
                      <span>{sk?.name ?? sid}</span>
                    </span>
                  )
                })}
              </div>
            ) : null}
            {msg.text ? <div className="cete_user_text"><MentionText text={msg.text} /></div> : null}
            {msg.attachments && msg.attachments.length > 0 ? (
              <div className="cete_att_list">
                {msg.attachments.map(att => att.isImage ? (
                  <img key={att.id} src={att.url} alt={att.fileName} className="cete_att_img" onClick={() => setLightboxUrl(att.url)} />
                ) : (
                  <a key={att.id} href={`${att.url}&download=1`} className="cete_att_chip" download={att.fileName}>
                    <FileIcon path={att.fileName} /> {att.fileName}
                  </a>
                ))}
              </div>
            ) : null}
          </>
        )}
      </div>
      {!isEditing ? (
        <div className="cete_user_actions">
          {onReply ? (
            <button
              type="button"
              className="cete_icon_btn"
              title={t("Reply / Quote")}
              aria-label={t("Reply / Quote")}
              onClick={onReply}
            >
              <Icon name="reply" size={13} />
            </button>
          ) : null}
          {onBranch && <BranchButton disabled={sending} onClick={onBranch} />}
          {msg.text ? (
            <button
              type="button"
              className="cete_icon_btn"
              title={t("Edit and resend")}
              aria-label={t("Edit and resend")}
              disabled={sending}
              onClick={() => setEditingMsg({ id: msg.id, text: msg.text, explicitSkillIds: msg.explicitSkillIds })}
            >
              <Icon name="edit" size={13} />
            </button>
          ) : null}
          <button
            type="button"
            className="cete_icon_btn cete_icon_danger"
            title={t("Delete message")}
            aria-label={t("Delete message")}
            disabled={sending}
            onClick={() => void handleDeleteMessage(msg.id)}
          >
            <Icon name="trash" size={13} />
          </button>
        </div>
      ) : null}
    </div>
  )
}
