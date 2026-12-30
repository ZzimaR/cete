import { Notice } from '../../components/ui/Notice.tsx'
import { useEffect, useState } from 'react'
import type { BackupMode, BackupPreview, BackupStatus } from '@cete/contracts/desktop.ts'
import { t } from '../../i18n/index.ts'
import { SettingGroup, SettingRow } from './rows.tsx'

export function BackupOptions() {
  const bridge = window.ceteDesktop
  const [preview, setPreview] = useState<BackupPreview>()
  const [status, setStatus] = useState<BackupStatus>()
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState(false)
  const act = async (work: () => Promise<void>) => {
    setBusy(true)
    setError(false)
    try { await work() } catch { setError(true) } finally { setBusy(false) }
  }
  useEffect(() => {
    void act(async () => setStatus(await bridge.backupStatus()))
  }, [bridge])
  const choices = { export: t("Export backup"), restore: t("Restore backup"), import: t("Import from DSH") }
  const pending = status?.state === 'queued'
  const review = (mode: BackupMode) => void act(async () => {
    setPreview(await bridge.backupPreview(mode))
  })
  const cancel = () => void act(async () => {
    await bridge.backupCancel()
    setPreview(undefined)
    setStatus(undefined)
  })
  const confirm = (token: string) => void act(async () => {
    setStatus(await bridge.backupQueue(token))
    setPreview(undefined)
  })

  const hints = {
    export: t("Save a plain-text copy you can take with you. Conversations may contain sensitive information."),
    restore: t("Replace current data with a backup. Only restore from a source you trust."),
    import: t("Quit DSH, then choose the Cete folder containing bots.json. Only agents, rooms, sessions and skills will be imported."),
  }
  return <SettingGroup title={t("Backup and migration")}
    note={t("Includes agents, rooms, session text, skills, regular memories and scheduled tasks. Keys, workspaces, attachments and tool records are left out.")}>
    {preview ? <div className="cete_set_block"><div className="cete_backup_review" role="status">
      <strong>{choices[preview.mode]}</strong>
      <span dir="auto">{preview.path}</span>
      <div>{t("{targets} agents and rooms · {sessions} sessions · {messages} messages", {
        targets: preview.targets, sessions: preview.sessions, messages: preview.messages,
      })}</div>
      <div>{t("{skills} skills · {memories} memories · {schedules} schedules", {
        skills: preview.skills, memories: preview.memories, schedules: preview.schedules,
      })}</div>
      {preview.mode === 'export' ? <span>{t("These counts reflect the preview. The latest data at exit will be exported on the next launch.")}</span> : <>
        <strong>{t("This replaces your data on the next launch. Your original folder is kept separately. Data will not be merged.")}</strong>
        <span>{t("Restored agents are read-only and use the default model. Memories require review and schedules stay disabled.")}</span>
      </>}
      <div className="cete_workspace_actions">
        <button className="cete_btn" type="button" disabled={busy} onClick={cancel}>{t("Cancel")}</button>
        <button className={preview.mode === 'export' ? 'cete_btn cete_btn_primary' : 'cete_btn cete_btn_danger'}
          type="button" disabled={busy} onClick={() => confirm(preview.token)}>
          {preview.mode === 'export' ? t("Confirm export") : t("Replace current data")}
        </button>
      </div>
    </div></div> : <>
      {status && <div className="cete_set_block"><div className="cete_backup_review" role="status">
        <strong>{choices[status.mode]} · {pending ? t("Queued. Quit the application completely, then reopen it.")
          : status.state === 'complete' ? t("Completed") : t("Operation failed. Check the location and files.")}</strong>
        <span dir="auto">{status.path}</span>
        {status.previous && <span>{t("Original data folder")} · {status.previous}</span>}
        <div><button type="button" className="cete_btn" disabled={busy} onClick={cancel}>
          {pending ? t("Cancel operation") : t("Close")}
        </button></div>
      </div></div>}
      {!pending && (Object.keys(choices) as BackupMode[]).map(mode => <SettingRow key={mode} label={choices[mode]} hint={hints[mode]}>
        <button className="cete_btn" type="button" disabled={busy} aria-label={choices[mode]} onClick={() => review(mode)}>{mode === 'export' ? t("Choose location") : t("Choose file")}</button>
      </SettingRow>)}
    </>}
    {error && <Notice tone="error">{t("Operation failed. Check the location and files.")}</Notice>}
  </SettingGroup>
}
