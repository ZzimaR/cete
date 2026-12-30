import type { ReactNode } from 'react'
import { t } from '../../i18n/index.ts'
import { Icon } from './icons.tsx'
import { useShellDialog } from './useShellDialog.ts'

/**
 * The one way to open a window over the workbench. The browser keeps the focus inside,
 * closes the front window first on Escape, and returns the focus when it closes.
 * Mark the field that should have the focus with `data-autofocus`.
 */
export function Dialog({ label, labelledBy, describedBy, alert, className = '', busy = false, onClose, onKeyDown, children }: {
  label?: string
  labelledBy?: string
  describedBy?: string
  /** Asks a question that must be answered first. */
  alert?: boolean
  className?: string
  /** Work is running, so the window cannot be left yet. */
  busy?: boolean
  onClose: () => void
  onKeyDown?: React.KeyboardEventHandler<HTMLDialogElement>
  children: ReactNode
}) {
  const ref = useShellDialog()
  const leave = () => { if (!busy) onClose() }
  // React passes these events on from windows and file fields inside this one.
  const own = (event: React.SyntheticEvent) => event.target === event.currentTarget
  return <dialog ref={ref} className={'cete_modal ' + className} role={alert ? 'alertdialog' : undefined}
    aria-label={label} aria-labelledby={labelledBy} aria-describedby={describedBy}
    onCancel={event => {
      if (!own(event)) return
      event.preventDefault()
      leave()
    }}
    onClose={event => {
      // A second Escape in a row closes the element without asking. React decides whether it goes.
      if (!own(event) || !event.currentTarget.isConnected || event.currentTarget.open) return
      event.currentTarget.showModal()
      leave()
    }}
    onKeyDown={event => {
      onKeyDown?.(event)
      if (event.key === 'Escape') event.stopPropagation()
    }}
    onMouseDown={event => {
      event.stopPropagation()
      if (own(event)) leave()
    }}
    onClick={event => event.stopPropagation()}>
    {children}
  </dialog>
}

export function DialogHead({ title, id, busy, onClose, children }: {
  title: ReactNode
  id?: string
  busy?: boolean
  onClose: () => void
  /** Shown before the title. */
  children?: ReactNode
}) {
  return <div className="cete_modal_head">
    {children}
    <h2 id={id} className="cete_modal_title">{title}</h2>
    <button type="button" className="cete_icon_btn" disabled={busy} title={t("Close")} aria-label={t("Close")} onClick={onClose}>
      <Icon name="close" size={16} />
    </button>
  </div>
}
