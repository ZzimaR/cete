import type { MemoryRecord } from '@cete/contracts/types.ts'
import type { MemorySavePayload } from '../../api/index.ts'
import { getLocale, t } from '../../i18n/index.ts'
import { CeteSelect } from '../../components/ui/ui.tsx'

type Lifetime = Pick<MemorySavePayload, 'idleDays' | 'expiresAtMs'>
const day = 86_400_000

function localDate(ms: number) {
  const date = new Date(ms)
  return new Date(ms - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 10)
}

export function LifetimeEditor({ value, onChange }: { value: Lifetime; onChange: (next: Lifetime) => void }) {
  const mode = value.idleDays != null ? 'idle' : value.expiresAtMs != null ? 'date' : 'keep'
  return <>
    <div className="cete_field">
      <span className="cete_label">{t("Retention")}</span>
      <CeteSelect ariaLabel={t("Retention")} value={mode}
        options={[
          { value: 'keep', label: t("Keep indefinitely") },
          { value: 'idle', label: t("Expire after inactivity") },
          { value: 'date', label: t("Expire on a date") },
        ]}
        onChange={next => onChange({
          idleDays: next === 'idle' ? 30 : null,
          expiresAtMs: next === 'date' ? Date.parse(localDate(Date.now() + 30 * day) + 'T23:59:59.999') : null,
        })} />
    </div>
    {mode === 'idle' && <label className="cete_field">
      <span className="cete_label">{t("Days without use")}</span>
      <input className="cete_input" type="number" min={1} max={3650} required
        value={value.idleDays || ''} onChange={e => onChange({ idleDays: Number(e.target.value), expiresAtMs: null })} />
    </label>}
    {mode === 'date' && <label className="cete_field">
      <span className="cete_label">{t("Keep through this date")}</span>
      <input className="cete_input" type="date" min={localDate(Date.now())} required
        value={localDate(value.expiresAtMs!)} onChange={e => {
          if (e.target.value) onChange({ idleDays: null, expiresAtMs: Date.parse(e.target.value + 'T23:59:59.999') })
        }} />
    </label>}
  </>
}

export function LifetimeBadge({ item }: { item: MemoryRecord }) {
  if (item.expiresAtMs == null) return null
  const date = new Date(item.expiresAtMs).toLocaleDateString(getLocale())
  const expired = item.expiresAtMs <= Date.now()
  return <span className="cete_lifetime" data-expired={expired} title={new Date(item.expiresAtMs).toLocaleString(getLocale())}>
    {expired ? t("Expired on {date}", { date }) : item.idleDays
      ? t("Expires after {days} days without use", { days: item.idleDays }) : t("Keep through {date}", { date })}
  </span>
}
