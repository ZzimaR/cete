import type { ReactNode } from 'react'
import { Icon } from '../../components/ui/icons.tsx'
import { t } from '../../i18n/index.ts'

export function PluginGrid({ children }: { children: ReactNode }) {
  return <div className="cete_plugin_grid">{children}</div>
}

/** What a plugin is, at a glance. The whole card opens it, and `children` is its one control. */
export function PluginCard({ mark, name, summary, note, open, children }: {
  mark: ReactNode; name: string; summary: string; note?: ReactNode; open: () => void; children?: ReactNode
}) {
  return <article className="cete_plugin_card">
    {mark}
    <div>
      <button type="button" onClick={open}>{name}</button>
      <p>{summary}</p>
      {note && <small>{note}</small>}
    </div>
    {children && <span className="cete_plugin_control">{children}</span>}
  </article>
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
