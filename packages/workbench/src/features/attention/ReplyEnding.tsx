import type React from 'react'
import { t } from '../../i18n/index.ts'
import { Icon } from '../../components/ui/icons.tsx'

/** One layout for every ending: icon badge, plain sentence, then actions. */
export function ReplyEnding({ tone, text, raw, children }: {
  tone: 'error' | 'neutral'
  text: string
  /** The provider's own message, for reports and searches. */
  raw?: string
  children?: React.ReactNode
}) {
  const detail = raw ? t(raw) : undefined
  const showDetail = Boolean(detail && detail !== text)
  return (
    <div className="cete_ending" data-tone={tone} role={tone === 'error' ? 'alert' : 'status'}>
      <span className="cete_ending_icon" aria-hidden="true">
        <Icon name={tone === 'error' ? 'errorCircle' : 'stop'} size={14} />
      </span>
      <div className="cete_ending_body">
        <span className="cete_ending_text">{text}</span>
        {showDetail && <details><summary>{t("Error details")}</summary><code>{detail}</code></details>}
      </div>
      {children && <span className="cete_ending_actions">{children}</span>}
    </div>
  )
}
