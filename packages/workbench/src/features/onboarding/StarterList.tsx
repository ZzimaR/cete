import { useState } from 'react'
import { Icon, type IconName } from '../../components/ui/icons.tsx'
import { t } from '../../i18n/index.ts'
import { updatePreferences, useWorkbenchPreferences } from '../../preferences/workbenchPreferences.ts'

const ROWS = 4

export interface Starter {
  icon: IconName
  label: string
  /** Missing while the message box holds something this starter would replace. */
  run?: () => void
}

/** A few tasks to try in an empty session. */
export function StarterList({ items, busy }: { items: readonly Starter[]; busy?: boolean }) {
  const { showStarters } = useWorkbenchPreferences()
  const [from, setFrom] = useState(0)
  if (!showStarters || !items.length) return null
  const rows = Array.from({ length: Math.min(ROWS, items.length) }, (_, index) => items[(from + index) % items.length]!)
  return (
    <div className="cete_try" role="group" aria-label={t("Starter prompts")} data-idle={rows.every(item => !item.run)}>
      <div key={from} className="cete_try_rows">
        {rows.map(item => <button type="button" key={item.label} disabled={busy || !item.run} onClick={item.run}>
          <Icon name={item.icon} size={16} /><span>{t(item.label)}</span>
        </button>)}
      </div>
      <footer>
        {items.length > ROWS && <button type="button" aria-label={t("Show others")} title={t("Show others")} onClick={() => setFrom((from + ROWS) % items.length)}>
          <Icon name="shuffle" size={14} /><span>{t("Show others")}</span>
        </button>}
        <button type="button" aria-label={t("Hide these")} title={t("Turn them back on in Settings, under Chat & input")} onClick={() => updatePreferences({ showStarters: false })}>
          <Icon name="close" size={14} /><span>{t("Hide these")}</span>
        </button>
      </footer>
    </div>
  )
}
