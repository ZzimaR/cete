import { useState } from 'react'
import type { DamagedFile } from '@cete/contracts/types.ts'
import { Notice } from '../../components/ui/Notice.tsx'
import { t } from '../../i18n/index.ts'

const SEEN = 'cete.damageSeen'

/** Says once which data could not be read and where the original went. */
export function DamageNotice({ files, onRestore }: { files?: DamagedFile[]; onRestore?: () => void }) {
  const [seenAt, setSeenAt] = useState(() => {
    try { return Number(localStorage.getItem(SEEN)) || 0 } catch { return 0 }
  })
  const kinds = new Set(files?.filter(file => file.atMs > seenAt).map(file => file.kind))
  if (!files || !kinds.size) return null
  const dismiss = () => {
    const latest = Math.max(...files.map(file => file.atMs))
    setSeenAt(latest)
    try { localStorage.setItem(SEEN, String(latest)) } catch { /* Shown again next time. */ }
  }
  const emptied = kinds.has('memory') && kinds.has('skills') ? t("The memory and skills files could not be read and were replaced with empty ones.")
    : kinds.has('memory') ? t("The memory file could not be read and was replaced with an empty one.")
      : kinds.has('skills') ? t("The skills file could not be read and was replaced with an empty one.") : ''
  return <Notice tone="warning" title={t("Some data files were damaged")} onClose={dismiss}
    actions={onRestore && <button type="button" className="cete_btn cete_btn_sm" onClick={onRestore}>{t("Restore backup")}</button>}>
    {emptied && <div>{emptied}</div>}
    {kinds.has('sessions') && <div>{t("The session list was rebuilt from the chat history. These sessions are now read-only and some titles may have changed.")}</div>}
    <div>{t("The originals are kept in the \"damaged\" folder of the data directory.")}</div>
  </Notice>
}
