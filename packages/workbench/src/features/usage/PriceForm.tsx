import type { Price, UsageChange } from '@cete/contracts/usage.ts'
import { t } from '../../i18n/index.ts'

/** What a model costs, in USD per million tokens. Used on the usage page and in the settings of a model. */
export function PriceForm({ model, price, busy, compact, onChange }: {
  model: string; price?: Price; busy: boolean; compact?: boolean; onChange: (change: UsageChange) => void
}) {
  const fields = { input: t("Uncached input"), cached: t("Cache hits"), output: t("Output") }
  return <form className="cete_usage_form" key={JSON.stringify([model, price])} data-compact={compact || undefined}
    onSubmit={event => {
      event.preventDefault()
      const form = new FormData(event.currentTarget)
      onChange({ price: { model: model.trim(), input: Number(form.get('input')), cached: Number(form.get('cached')), output: Number(form.get('output')) } })
    }}>
    {(Object.keys(fields) as (keyof typeof fields)[]).map(key => <label className="cete_field" key={key}>
      <span className="cete_label">{fields[key]}</span>
      <input className="cete_input" required type="number" min="0" step="any" name={key} defaultValue={price?.[key]} />
    </label>)}
    <div className="cete_usage_form_actions">
      <button className={compact ? 'cete_btn' : 'cete_btn cete_btn_primary'} disabled={busy || !model.trim()}>{t("Save price")}</button>
      {price && <button type="button" className="cete_btn cete_btn_danger" disabled={busy} onClick={() => onChange({ removePrice: model })}>{t("Remove custom price")}</button>}
    </div>
  </form>
}
