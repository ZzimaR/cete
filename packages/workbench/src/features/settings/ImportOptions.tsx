import { useState } from 'react'
import { t } from '../../i18n/index.ts'
import { ImportHistory } from '../sessions/ImportHistory.tsx'
import { SettingGroup, SettingRow } from './rows.tsx'

export type ImportTargets = Omit<React.ComponentProps<typeof ImportHistory>, 'back'>

export function ImportOptions(targets: ImportTargets) {
  const [open, setOpen] = useState(false)
  return <SettingGroup title={t("Import")}>
    <SettingRow label={t("Import chats")} hint={t("Pick chats from Codex or Claude Code on this computer. The originals stay unchanged.")}>
      <button type="button" className="cete_btn" onClick={() => setOpen(true)}>{t("Choose chats")}</button>
    </SettingRow>
    {open && <ImportHistory {...targets} back={() => setOpen(false)} />}
  </SettingGroup>
}
