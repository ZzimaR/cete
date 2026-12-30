import type { ReactNode } from 'react'
import { t } from '../../i18n/index.ts'
import { Icon, type IconName } from './icons.tsx'

export type NoticeTone = 'info' | 'success' | 'warning' | 'error'

const icons: Record<NoticeTone, IconName> = { info: 'info', success: 'checkCircle', warning: 'alert', error: 'errorCircle' }

/**
 * Every message the workbench shows about itself: errors, warnings, confirmations and hints that need a button.
 * Only the icon carries the color, so several notices stay calm and readable in both modes.
 */
export function Notice({ tone = 'info', title, children, actions, onClose, id }: {
  tone?: NoticeTone
  title?: ReactNode
  children?: ReactNode
  /** Buttons at the end. Use `cete_btn cete_btn_sm`. */
  actions?: ReactNode
  onClose?: () => void
  id?: string
}) {
  return <div id={id} className="cete_notice" data-tone={tone} role={tone === 'error' ? 'alert' : 'status'}>
    <span className="cete_notice_icon" aria-hidden="true"><Icon name={icons[tone]} size={14} /></span>
    <div className="cete_notice_text">{title && <strong>{title}</strong>}{children}</div>
    {actions && <div className="cete_notice_actions">{actions}</div>}
    {onClose && <button type="button" className="cete_icon_btn" aria-label={t("Close")} onClick={onClose}><Icon name="close" size={14} /></button>}
  </div>
}
