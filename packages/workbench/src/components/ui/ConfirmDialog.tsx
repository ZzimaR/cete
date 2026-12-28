import { t } from '../../i18n/index.ts'
import { Dialog, DialogHead } from './Dialog.tsx'

export interface ConfirmDialogProps {
  title: string
  message: string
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
  confirmLabel = t("确认"),
  cancelLabel = t("取消"),
  danger = true,
  busy = false,
  checkboxLabel,
  checkboxChecked = false,
  onCheckboxChange,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  return (
    <Dialog alert className="cete_confirm_modal" labelledBy="cete-confirm-title" busy={busy} onClose={onCancel}>
        <DialogHead id="cete-confirm-title" title={title} busy={busy} onClose={onCancel} />
        <div className="cete_modal_body">
          <p className="cete_confirm_msg">{message}</p>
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
          <button type="button" className="cete_btn" disabled={busy} onClick={onCancel} data-autofocus>
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`cete_btn ${danger ? 'cete_btn_danger' : 'cete_btn_primary'}`}
            disabled={busy}
            onClick={onConfirm}
          >
            {busy ? t("处理中…") : confirmLabel}
          </button>
        </div>
    </Dialog>
  )
}
