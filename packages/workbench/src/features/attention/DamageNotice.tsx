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
  const emptied = kinds.has('memory') && kinds.has('skills') ? t("记忆和技能文件无法读取，已换成新的空文件。")
    : kinds.has('memory') ? t("记忆文件无法读取，已换成新的空文件。")
      : kinds.has('skills') ? t("技能文件无法读取，已换成新的空文件。") : ''
  return <Notice tone="warning" title={t("有数据文件损坏")} onClose={dismiss}
    actions={onRestore && <button type="button" className="cete_btn cete_btn_sm" onClick={onRestore}>{t("恢复备份")}</button>}>
    {emptied && <div>{emptied}</div>}
    {kinds.has('sessions') && <div>{t("会话列表已根据聊天记录重建，这些会话改为只读，标题可能有变化。")}</div>}
    <div>{t("原文件保留在数据目录的 damaged 文件夹。")}</div>
  </Notice>
}
