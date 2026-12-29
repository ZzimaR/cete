import { useState } from 'react'
import { t } from '../../i18n/index.ts'
import { ImportHistory } from '../sessions/ImportHistory.tsx'
import { SettingGroup, SettingRow } from './rows.tsx'

export type ImportTargets = Omit<React.ComponentProps<typeof ImportHistory>, 'back'>

export function ImportOptions(targets: ImportTargets) {
  const [open, setOpen] = useState(false)
  return <SettingGroup title={t("导入")}>
    <SettingRow label={t("导入对话")} hint={t("从本机的 Codex 或 Claude Code 挑选会话，原记录不变。")}>
      <button type="button" className="cete_btn" onClick={() => setOpen(true)}>{t("选择对话")}</button>
    </SettingRow>
    {open && <ImportHistory {...targets} back={() => setOpen(false)} />}
  </SettingGroup>
}
