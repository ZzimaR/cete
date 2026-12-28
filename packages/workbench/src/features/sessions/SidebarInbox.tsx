import { useEffect, useState } from 'react'
import type { InboxItemRecord } from '@cete/contracts/types.ts'
import { ceteApi } from '../../api/index.ts'
import { displayTaskMessage, t } from '../../i18n/index.ts'
import { Icon } from '../../components/ui/icons.tsx'

export function SidebarInbox({ unreadCount, unreadOnly, limit, preview, openInbox }: {
  unreadCount: number; unreadOnly: boolean; limit: number; preview: boolean; openInbox: (id?: string) => void
}) {
  const [items, setItems] = useState<InboxItemRecord[]>()
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    let active = true
    const refresh = () => setRetry(n => n + 1)
    window.addEventListener('focus', refresh)
    setFailed(false)
    // Match the task center's window so every preview can be expanded there.
    void ceteApi.listInbox({ limit: 80 }).then(result => {
      if (active) setItems(result.items)
    }).catch(() => { if (active) setFailed(true) })
    return () => {
      active = false
      window.removeEventListener('focus', refresh)
    }
  }, [unreadCount, retry])
  const rows = items?.filter(item => !unreadOnly || !item.read).slice(0, limit)
  if (failed) return <button type="button" className="cete_text_action" onClick={() => setRetry(n => n + 1)}>{t("重试加载收件箱")}</button>
  if (!rows?.length) return <div className="cete_section_empty">{items ? t("暂无通知") : t("加载收件箱…")}</div>
  return <>{rows.map(item => (
    <button type="button" key={item.id} className="cete_session_row" title={displayTaskMessage(item.title)} onClick={() => openInbox(item.id)}>
      <Icon name="mail" size={14} />
      <span>{displayTaskMessage(item.title)}{preview && <em>{displayTaskMessage(item.body)}</em>}</span>
      {!item.read && <i className="cete_unread" role="img" aria-label={t("未读")} />}
    </button>
  ))}</>
}
