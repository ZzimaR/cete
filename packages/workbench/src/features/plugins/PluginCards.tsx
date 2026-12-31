import { useId, type ReactNode } from 'react'
import { Icon } from '../../components/ui/icons.tsx'
import { t } from '../../i18n/index.ts'

export function PluginGrid({ children }: { children: ReactNode }) {
  return <div className="cete_plugin_grid">{children}</div>
}

/** A single action across the whole card, including its status badge. */
export function PluginCard({ mark, name, summary, note, open, children }: {
  mark: ReactNode; name: string; summary: string; note?: ReactNode; open: () => void; children?: ReactNode
}) {
  const description = useId()
  return <button type="button" className="cete_plugin_card" onClick={open} aria-label={name} aria-describedby={children ? description + ' ' + description + '-status' : description}>
    {mark}
    <span className="cete_plugin_copy">
      <strong title={name}>{name}</strong>
      <span id={description}>{summary}{note && <small>{note}</small>}</span>
    </span>
    {children && <span id={description + '-status'} className="cete_plugin_control">{children}</span>}
  </button>
}

/** One plugin on a page of its own: what it is, the facts about it, then what it holds. */
export function PluginDetail({ mark, name, summary, facts, back, actions, children }: {
  mark: ReactNode; name: string; summary: string; facts: ReadonlyArray<readonly [name: string, value: ReactNode]>
  back: () => void; actions?: ReactNode; children?: ReactNode
}) {
  return <section className="cete_plugin_detail" aria-label={name}>
    <button type="button" className="cete_text_action" onClick={back}><Icon name="arrowLeft" size={14} />{t("All plugins")}</button>
    <header>
      {mark}
      <div><h3>{name}</h3><p>{summary}</p></div>
      {actions && <span className="cete_plugin_control">{actions}</span>}
    </header>
    <dl>{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    {children}
  </section>
}
