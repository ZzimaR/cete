import { useId } from 'react'
import { t } from '../../i18n/index.ts'
import { Notice } from './Notice.tsx'
import { Dialog, DialogHead } from './Dialog.tsx'

export interface ConfirmDialogProps {
  title: string
  message: string
  error?: string
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
  busy?: boolean
  checkboxLabel?: string
  checkboxChecked?: boolean
  onCheckboxChange?: (checked: boolean) => void
  onConfirm: () => void
  onCancel: () => void
}

export function ConfirmDialog({
  title,
  message,
  error,
  confirmLabel = t("Confirm"),
  cancelLabel = t("Cancel"),
  danger = true,
  busy = false,
  checkboxLabel,
  checkboxChecked = false,
  onCheckboxChange,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const titleId = useId()
  const msgId = useId()
  return (
    <Dialog alert className="cete_confirm_modal" labelledBy={titleId} describedBy={msgId} busy={busy} onClose={onCancel}>
        <DialogHead id={titleId} title={title} busy={busy} onClose={onCancel} />
        <div className="cete_modal_body">
          <p id={msgId} className="cete_confirm_msg">{message}</p>
          {error && <Notice tone="error">{error}</Notice>}
          {checkboxLabel && onCheckboxChange ? (
            <label className="cete_member_row cete_confirm_check">
              <input
                type="checkbox"
                checked={checkboxChecked}
                disabled={busy}
                onChange={e => onCheckboxChange(e.target.checked)}
              />
              <span>{checkboxLabel}</span>
            </label>
          ) : null}
        </div>
        <div className="cete_modal_foot cete_confirm_foot">
          <button type="button" className="cete_btn cete_btn_subtle" disabled={busy} onClick={onCancel} data-autofocus>
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`cete_btn ${danger ? 'cete_btn_danger' : 'cete_btn_primary'}`}
            disabled={busy}
            onClick={onConfirm}
          >
            {busy ? t("Working…") : confirmLabel}
          </button>
        </div>
    </Dialog>
  )
}
