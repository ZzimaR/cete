import { Notice } from '../../components/ui/Notice.tsx'
import { displayQuotePreview, displayQuoteSender, getLocale, t } from '../../i18n/index.ts'
import { useEffect, useState } from 'react'
import { quotesOf } from '@cete/contracts/quote.ts'
import { Icon } from '../../components/ui/icons.tsx'
import type { PublicBotRecord } from '@cete/contracts/types.ts'
import type { Conversation } from './useRunStream.ts'

interface Props {
  bots: ReadonlyMap<string, PublicBotRecord>
  conversation: Pick<Conversation,
    'sending' | 'queuedMessages' | 'removeQueuedMessage' | 'updateQueuedMessage' | 'sendQueuedNow' | 'interruptQueuedNow' | 'resumeQueue'>
}

export function DeliveryQueue({
  bots, conversation,
}: Props) {
  const { sending, queuedMessages, removeQueuedMessage, updateQueuedMessage, sendQueuedNow, interruptQueuedNow, resumeQueue } = conversation
  const held = queuedMessages.filter(item => item.held)
  const [editingQueue, setEditingQueue] = useState<{ id: string; text: string } | null>(null)
  useEffect(() => {
    if (editingQueue && !queuedMessages.some(item => item.id === editingQueue.id)) {
      setEditingQueue(null)
    }
  }, [editingQueue, queuedMessages])
  if (!queuedMessages.length) return null

  return (
    <div className="cete_queue_bar" aria-label={t("Queued messages")}>
      {held.length > 0 && <Notice tone="warning" actions={<button type="button" className="cete_btn cete_btn_sm" onClick={() => void resumeQueue(held[0]!.id)}>{t("Resume sending")}</button>}>
        {t("Queued messages paused: {count}", { count: held.length })}
      </Notice>}
      {queuedMessages.map((item) => {
        const isEditing = editingQueue?.id === item.id
        const quotes = quotesOf(item).map(quote => ({ preview: displayQuotePreview(quote),
          name: displayQuoteSender(quote, quote.senderId ? bots.get(quote.senderId) : undefined),
        }))
        const senders = new Intl.ListFormat(getLocale(), { type: 'unit' }).format([...new Set(quotes.map(quote => quote.name))])
        const saveEdit = async () => {
          if (!editingQueue) return
          const trimmed = editingQueue.text.trim()
          if (!trimmed && item.attachmentIds.length === 0) return
          if (await updateQueuedMessage(item.id, trimmed)) {
            setEditingQueue(current => current === editingQueue ? null : current)
          }
        }
        return (
          <div key={item.id} className="cete_queue_item">
            <span className="cete_queue_lead" aria-hidden="true">
              <Icon name="chat" size={14} />
            </span>
            {isEditing ? (
              <input
                type="text"
                className="cete_queue_input"
                aria-label={t("Edit queued message")}
                value={editingQueue.text}
                autoFocus
                onChange={(e) => setEditingQueue({ id: item.id, text: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    e.preventDefault()
                    saveEdit()
                  } else if (e.key === 'Escape') {
                    e.preventDefault()
                    setEditingQueue(null)
                  }
                }}
              />
            ) : (
              <span className="cete_queue_text" title={[...quotes.map(quote => t("{name}: {preview}", quote)), item.text, ...item.fileNames].filter(Boolean).join(' · ')}>
                {item.error ? `${t(item.error)} · ` : ''}
                {item.replyTo ? <span className="cete_queue_quote">↩ {senders} · </span> : null}
                {item.text}{item.fileNames.length ? ` [${item.fileNames.join(', ')}]` : ''}
              </span>
            )}
            <div className="cete_queue_actions">
              {isEditing ? (
                <>
                  <button
                    type="button"
                    className="cete_icon_btn"
                    title={t("Save")}
                    aria-label={t("Save queued message")}
                    disabled={!editingQueue.text.trim() && item.attachmentIds.length === 0}
                    onClick={saveEdit}
                  >
                    <Icon name="check" size={14} />
                  </button>
                  <button
                    type="button"
                    className="cete_icon_btn"
                    title={t("Cancel")}
                    aria-label={t("Cancel editing")}
                    onClick={() => setEditingQueue(null)}
                  >
                    <Icon name="close" size={14} />
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="cete_icon_btn"
                    title={t("Edit")}
                    aria-label={t("Edit queued message")}
                    onClick={() => setEditingQueue({ id: item.id, text: item.text })}
                  >
                    <Icon name="edit" size={14} />
                  </button>
                  <button
                    type="button"
                    className="cete_icon_btn"
                    title={t("Delete")}
                    aria-label={t("Delete queued message")}
                    onClick={() => removeQueuedMessage(item.id)}
                  >
                    <Icon name="trash" size={14} />
                  </button>
                  <button
                    type="button"
                    className="cete_icon_btn"
                    title={item.error ? t("Resend") : t("Send first")}
                    aria-label={item.error ? t("Resend") : t("Send first")}
                    onClick={() => sendQueuedNow(item.id)}
                  >
                    <Icon name="arrowUp" size={14} />
                  </button>
                  {sending && !item.error && (
                    <button
                      type="button"
                      className="cete_icon_btn"
                      title={t("Interrupt current reply and send now")}
                      aria-label={t("Interrupt and send now")}
                      onClick={() => interruptQueuedNow(item.id)}
                    >
                      <Icon name="bolt" size={14} />
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}
