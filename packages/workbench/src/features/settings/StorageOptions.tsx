import { Notice } from '../../components/ui/Notice.tsx'
import { useState } from 'react'
import type { CeteStatusSnapshot } from '@cete/contracts/types.ts'
import { ceteApi } from '../../api/index.ts'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog.tsx'
import { fileSize } from '../../components/ui/fileSize.ts'
import { t } from '../../i18n/index.ts'
import { modelLabel } from '../models/modelLabels.ts'
import { SettingGroup, SettingRow } from './rows.tsx'

type CleanupTarget = 'history' | 'attachments' | 'workspaces'

export function StorageOptions({ status, statusError, onChanged }: {
  status?: CeteStatusSnapshot; statusError: string; onChanged: () => void
}) {
  const [cleanupConfirm, setCleanupConfirm] = useState<CleanupTarget | null>(null)
  const [folderError, setFolderError] = useState(false)
  const [cleaningUp, setCleaningUp] = useState(false)
  const [cleanupNotice, setCleanupNotice] = useState('')
  const [workspaceUse, setWorkspaceUse] = useState<Awaited<ReturnType<typeof ceteApi.measureWorkspaces>> | 'unknown'>()

  const confirmCleanup = async () => {
    if (!cleanupConfirm) return
    setCleaningUp(true)
    setCleanupNotice('')
    try {
      const res = await ceteApi.cleanupStorage({
        clearHistory: cleanupConfirm === 'history',
        clearAttachments: cleanupConfirm === 'attachments',
        clearWorkspaces: cleanupConfirm === 'workspaces',
      })
      setCleanupConfirm(null)
      onChanged()
      if (cleanupConfirm === 'history') setCleanupNotice(t("Conversation messages cleared: {count}", { count: res.historyCleared }))
      else if (cleanupConfirm === 'attachments') setCleanupNotice(t("Cached attachments cleared: {count}", { count: res.attachmentsCleared }))
      else setCleanupNotice(t("Managed folders cleared: {count}", { count: res.workspacesCleared }))
      setTimeout(() => setCleanupNotice(''), 3500)
    } catch (err) {
      setCleanupConfirm(null)
      setCleanupNotice(t("Cleanup failed: {error}", { error: err instanceof Error ? err.message : String(err) }))
    } finally {
      setCleaningUp(false)
    }
  }

  const askWorkspaceCleanup = () => {
    setWorkspaceUse(undefined)
    setCleanupConfirm('workspaces')
    void ceteApi.measureWorkspaces().then(setWorkspaceUse, () => setWorkspaceUse('unknown'))
  }
  const workspaceMessage = workspaceUse === undefined ? t("Counting files…")
    : workspaceUse === 'unknown' ? t("The files could not be counted. Continuing permanently deletes everything your agents created in managed folders.")
    : !workspaceUse.files ? t("There are no files in the managed folders.")
    : t("This permanently deletes {count} files your agents created ({size}). Your own project folders are not affected. Copy anything you want to keep first, from: {path}", {
      count: workspaceUse.files + (workspaceUse.partial ? '+' : ''), size: fileSize(workspaceUse.bytes), path: workspaceUse.path,
    })

  const CLEANUP_META: Record<CleanupTarget, { title: string; message: string; confirmLabel: string }> = {
    history: {
      title: t("Clear all session history"),
      message: t("This clears the history of every agent and room. The agents themselves are kept. This cannot be undone."),
      confirmLabel: t("confirm::Clear history"),
    },
    attachments: {
      title: t("Clear attachment cache"),
      message: t("This deletes every cached image and file. Attachments in past messages can no longer be previewed."),
      confirmLabel: t("confirm::Clear attachments"),
    },
    workspaces: {
      title: t("Clear all managed working directories"),
      message: workspaceMessage,
      confirmLabel: t("confirm::Clear workspace"),
    },
  }

  const reading = statusError || t("Reading…")
  return <>
    <SettingGroup title={t("Clean up")} note={t("Only Cete-managed directories are cleared. Custom external paths are left alone.")}>
      {cleanupNotice && <div className="cete_set_block"><Notice>{cleanupNotice}</Notice></div>}
      <SettingRow label={t("Session history")} hint={t("Clear the history of all agents and rooms")}>
        <button type="button" className="cete_btn cete_btn_danger" onClick={() => setCleanupConfirm('history')}>{t("Clear history")}</button>
      </SettingRow>
      <SettingRow label={t("Attachment cache")} hint={t("Delete cached images and files")}>
        <button type="button" className="cete_btn cete_btn_danger" onClick={() => setCleanupConfirm('attachments')}>{t("Clear attachments")}</button>
      </SettingRow>
      <SettingRow label={t("Managed workspace")} hint={t("Delete files your agents created in Cete-managed folders")}>
        <button type="button" className="cete_btn cete_btn_danger" onClick={askWorkspaceCleanup}>{t("Clear workspace")}</button>
      </SettingRow>
    </SettingGroup>
    <SettingGroup title={t("Run status")}>
      <SettingRow label={t("Contents")}><span className="cete_set_value">{status
        ? t("{bots} agents · {rooms} rooms · {skills} skills · {models} models", {
          bots: status.botsCount, rooms: status.roomsCount, skills: status.skillsCount, models: status.models.length,
        }) : reading}</span></SettingRow>
      {status && <>
        <SettingRow label={t("Default model")}><span className="cete_set_value">{status.defaultSelection ? modelLabel(status.defaultSelection.model) : t("Not set")}</span></SettingRow>
        <SettingRow label={t("Data directory")} hint={<code>{status.dataDir}</code>}>
          <button type="button" className="cete_btn" onClick={() => void window.ceteDesktop.openDataFolder().then(() => setFolderError(false), () => setFolderError(true))}>
            {folderError ? t("Could not open, try again") : t("Open folder")}</button></SettingRow>
      </>}
    </SettingGroup>
    {cleanupConfirm && <ConfirmDialog
      title={CLEANUP_META[cleanupConfirm].title}
      message={CLEANUP_META[cleanupConfirm].message}
      confirmLabel={CLEANUP_META[cleanupConfirm].confirmLabel}
      busy={cleaningUp || (cleanupConfirm === 'workspaces' && workspaceUse === undefined)}
      onConfirm={() => void confirmCleanup()}
      onCancel={() => setCleanupConfirm(null)}
    />}
  </>
}
