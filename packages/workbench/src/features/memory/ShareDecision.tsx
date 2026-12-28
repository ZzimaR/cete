import { Notice } from '../../components/ui/Notice.tsx'
import { useState } from 'react'
import type { MemoryRecord, PublicBotRecord } from '@cete/contracts/types.ts'
import { ceteApi } from '../../api/index.ts'
import { t } from '../../i18n/index.ts'
import { CeteSelect } from '../../components/ui/ui.tsx'

export function ShareDecision({ item, rooms, changed }: {
  item: MemoryRecord
  rooms: PublicBotRecord[]
  changed: () => void
}) {
  const [roomId, setRoomId] = useState('')
  const [text, setText] = useState('')
  const [pinned, setPinned] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const links = item.publications ?? []
  const available = rooms.filter(r => r.id !== item.scopeId && !links.some(link => link.roomId === r.id))
  const selected = available.find(r => r.id === roomId)
  async function commit(revoke?: string) {
    setBusy(true)
    setError('')
    try {
      if (revoke) await ceteApi.memoryAction(revoke, 'archive')
      else if (selected && text.trim()) await ceteApi.publishMemory(item, selected.id, text.trim(), pinned)
      changed()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return <div className="cete_decision_share">
    {links.map(link => <div key={link.id} className="cete_memory_meta">
      <span>{rooms.find(r => r.id === link.roomId)?.name ?? t("原群聊")}</span>
      <button type="button" disabled={busy} className="cete_memory_link" onClick={() => void commit(link.id)}>{t("撤回共享")}</button>
    </div>)}
    {links.length > 0 && <div className="cete_hint">{t("撤回后将停止引用，已发送的消息会保留。")}</div>}
    {!item.recallPaused && available.length > 0 && <>
      <CeteSelect disabled={busy} ariaLabel={t("共享到群聊")} placeholder={t("选择群聊")} value={selected?.id ?? ''}
        options={available.map(r => ({ value: r.id, label: r.name }))}
        onChange={id => { setRoomId(id); setText(''); setPinned(false); setError('') }} />
      {selected && <>
        <textarea className="cete_textarea" aria-label={t("可共享的结论")} value={text} rows={3}
          placeholder={t("只写群成员可以使用的结论，原文不会带入。")} maxLength={4000}
          disabled={busy} onChange={e => setText(e.target.value)} />
        <div className="cete_hint">{t("全群可用，包括新成员。来源变更或过期后自动停用。")}</div>
        <label className="cete_member_row">
          <input type="checkbox" checked={pinned} disabled={busy} onChange={e => setPinned(e.target.checked)} />
          {t("在本群置顶，优先加载这条约定")}
        </label>
        <button type="button" className="cete_btn cete_btn_primary" disabled={busy || !text.trim()}
          onClick={() => void commit()}>{t("保存为群决定")}</button>
      </>}
    </>}
    {error && <Notice tone="error">{error}</Notice>}
  </div>
}
