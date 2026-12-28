import type React from 'react'
import { t } from '../../i18n/index.ts'
import { Icon } from '../../components/ui/icons.tsx'

/** One layout for every ending: icon, plain sentence, then actions. */
export function ReplyEnding({ tone, text, raw, children }: {
  tone: 'error' | 'neutral'
  text: string
  /** The provider's own message, for reports and searches. */
  raw?: string
  children?: React.ReactNode
}) {
  return (
    <div className="cete_ending" data-tone={tone} role={tone === 'error' ? 'alert' : 'status'}>
      <Icon name={tone === 'error' ? 'alert' : 'stop'} size={15} />
      <div>
        <span>{text}</span>
        {raw && raw !== text && <details><summary>{t("错误详情")}</summary><code>{raw}</code></details>}
      </div>
      {children && <span className="cete_ending_actions">{children}</span>}
    </div>
  )
}
