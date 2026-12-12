import { t } from './i18n.ts'
import { useEffect } from 'react'
import { Icon } from './icons.tsx'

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
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        e.preventDefault()
        e.stopPropagation()
        onCancel()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [busy, onCancel])

  return (
    <div
      className="cete_backdrop"
      onMouseDown={(e) => {
        e.stopPropagation()
        if (e.target === e.currentTarget && !busy) onCancel()
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <div
        className="cete_modal cete_confirm_modal"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="cete-confirm-title"
        onMouseDown={e => e.stopPropagation()}
      >
        <div className="cete_modal_head">
          <div id="cete-confirm-title" className="cete_modal_title" style={{ flex: 1 }}>{title}</div>
          <button type="button" className="cete_icon_btn" disabled={busy} onClick={onCancel} aria-label={t("关闭")}>
            <Icon name="close" size={16} />
          </button>
        </div>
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
          <button type="button" className="cete_btn" disabled={busy} onClick={onCancel} autoFocus>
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
      </div>
    </div>
  )
}
