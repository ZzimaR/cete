import { useState, type ComponentProps } from 'react'
import type { StorageUsage } from '@cete/contracts/desktop.ts'
import { fileSize } from '../../components/ui/fileSize.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { getLocale, t } from '../../i18n/index.ts'

type Category = keyof StorageUsage['bytes']

/** The ring and the list share an order. Empty categories stay in the list only. */
export function StorageChart({ bytes, partial }: StorageUsage) {
  const [active, setActive] = useState<Category>()
  const total = Object.values(bytes).reduce((sum, size) => sum + size, 0)
  const labels: Record<Category, [string, ComponentProps<typeof Icon>['name'], string]> = {
    history: [t("Session history"), 'chat', 'var(--cete-series-1)'],
    attachments: [t("Attachment cache"), 'paperclip', 'var(--cete-series-4)'],
    workspaces: [t("Managed workspace"), 'folder', 'var(--cete-series-2)'],
    pages: [t("Website data and cache"), 'globe', 'var(--cete-series-3)'],
    backups: [t("Recovery snapshots"), 'history', 'var(--cete-series-5)'],
    other: [t("Other app data"), 'layers', 'color-mix(in srgb, var(--cete-series-1) 48%, var(--cete-fg-3))'],
  }
  const percent = new Intl.NumberFormat(getLocale(), { style: 'percent', maximumFractionDigits: 1 })
  const categories = (Object.keys(labels) as Category[]).sort((a, b) => bytes[b] - bytes[a])
  const data = categories.map((key, index) => {
    const [label, icon, color] = labels[key]
    const share = total ? bytes[key] / total : 0
    const start = total ? categories.slice(0, index).reduce((sum, name) => sum + bytes[name], 0) / total : 0
    const ratio = share > 0 && share < .001 ? '<' + percent.format(.001) : percent.format(share)
    return { key, label, icon, color, share, start, ratio, size: fileSize(bytes[key]) }
  })
  const selected = data.find(item => item.key === active)
  const size = fileSize(total)
  return <div className="cete_storage_chart" onMouseLeave={() => setActive(undefined)}>
    <div className="cete_storage_ring">
      <svg viewBox="0 0 200 200" fill="none" aria-hidden="true" onMouseLeave={() => setActive(undefined)}>
        {!total && <circle cx="100" cy="100" r="84" stroke="var(--cete-line)" strokeWidth="18" />}
        {data.map(({ key, color, start, share }) => {
          if (!share) return null
          const gap = share === 1 ? 0 : Math.min(.55, share * 20)
          return <circle key={key} cx="100" cy="100" r="84" transform="rotate(-90 100 100)" pathLength="100"
            stroke={color} strokeWidth={active === key ? 23 : 18} strokeDasharray={`${share * 100 - gap} 100`}
            strokeDashoffset={-start * 100 - gap / 2} opacity={active && active !== key ? .35 : 1}
            onMouseEnter={() => setActive(key)} />
        })}
      </svg>
      <div><strong>{selected ? selected.ratio : size}</strong>
        <span>{selected ? selected.label : partial ? t("Counted so far") : t("Total on this device")}</span></div>
    </div>
    <dl className="cete_storage_sizes" onMouseLeave={() => setActive(undefined)}>
      {data.map(({ key, icon, color, label, size, ratio }) =>
        <div key={key} data-active={key === active} onMouseEnter={() => setActive(bytes[key] ? key : undefined)}>
          <dt><span style={{ color: bytes[key] ? color : 'var(--cete-fg-4)' }}><Icon name={icon} size={16} /></span>{label}</dt>
          <dd><span>{ratio}</span>{size}</dd>
        </div>)}
    </dl>
  </div>
}
