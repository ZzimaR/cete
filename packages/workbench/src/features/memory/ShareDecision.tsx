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
      <span>{rooms.find(r => r.id === link.roomId)?.name ?? t("Original room")}</span>
      <button type="button" disabled={busy} className="cete_memory_link" onClick={() => void commit(link.id)}>{t("Revoke sharing")}</button>
    </div>)}
    {links.length > 0 && <div className="cete_hint">{t("Revoking stops future recall. Past messages remain.")}</div>}
    {!item.recallPaused && available.length > 0 && <>
      <CeteSelect disabled={busy} ariaLabel={t("Share with a room")} placeholder={t("Choose a room")} value={selected?.id ?? ''}
        options={available.map(r => ({ value: r.id, label: r.name }))}
        onChange={id => { setRoomId(id); setText(''); setPinned(false); setError('') }} />
      {selected && <>
        <textarea className="cete_textarea" aria-label={t("Conclusion to share")} value={text} rows={3}
          placeholder={t("Write only what the room can use. The original stays private.")} maxLength={4000}
          disabled={busy} onChange={e => setText(e.target.value)} />
        <div className="cete_hint">{t("All current and future members can use this. It retires when the source changes or expires.")}</div>
        <label className="cete_member_row">
          <input type="checkbox" checked={pinned} disabled={busy} onChange={e => setPinned(e.target.checked)} />
          {t("Pin in this room to prioritize this decision")}
        </label>
        <button type="button" className="cete_btn cete_btn_primary" disabled={busy || !text.trim()}
          onClick={() => void commit()}>{t("Save as room decision")}</button>
      </>}
    </>}
    {error && <Notice tone="error">{error}</Notice>}
  </div>
}
