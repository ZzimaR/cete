import { useState } from 'react'
import type { PublicBotRecord } from '@cete/contracts/types.ts'
import { ceteApi } from '../../api/index.ts'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog.tsx'
import { displayRosterName, t } from '../../i18n/index.ts'

export function DeleteBotDialog({ target, onDeleted, onCancel }: {
  target: PublicBotRecord
  onDeleted: () => void
  onCancel: () => void
}) {
  const room = target.kind === 'room'
  const name = displayRosterName(target)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const remove = async () => {
    setBusy(true)
    setError('')
    try {
      await ceteApi.deleteBot(target.id, false)
      onDeleted()
    } catch (err) {
      setError(t(err instanceof Error ? err.message : String(err)))
      setBusy(false)
    }
  }
  return <ConfirmDialog
    title={t(room ? "Delete room" : "Delete agent")}
    message={room
      ? t("Delete “{name}” and all its sessions? Room memories will be archived. Members, their own memories and local folders will be kept. This cannot be undone.", { name })
      : target.canManageBots
        ? t("Delete “{name}”, its chat history, and its agent memory? Your local project folders will not be touched. You can create a new Butler from the sidebar later, but this configuration and history cannot be restored.", { name })
        : t("Delete “{name}”, its chat history, and its agent memory? Your local project folders will not be touched. This cannot be undone.", { name })}
    confirmLabel={t("confirm::Delete")}
    busy={busy}
    error={error}
    onConfirm={() => void remove()}
    onCancel={onCancel}
  />
}
