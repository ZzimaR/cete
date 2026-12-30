import { Notice } from '../../components/ui/Notice.tsx'
import { FindingCard, GroupChecks } from './Organization.tsx'
import { useId, useState, type ReactNode } from 'react'
import { collectExceptions, consolidationScope, MAX_SOURCES, MAX_SUMMARY, type Consolidation, type Finding } from '@cete/contracts/consolidation.ts'
import { formatRule } from '@cete/contracts/lesson-rules.ts'
import type { ProjectRecord } from '@cete/contracts/projects.ts'
import type { MemoryRecord, PublicBotRecord } from '@cete/contracts/types.ts'
import { ceteApi } from '../../api/index.ts'
import { t } from '../../i18n/index.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { MemoryEntity } from './LessonOrigin.tsx'
import { RuleText } from './LessonRule.tsx'
import { PlaceHeading } from './PlaceHeading.tsx'
import { groupByPlace } from './places.ts'

interface ListProps {
  records: MemoryRecord[]
  groups: Consolidation[]
  findings: Finding[]
  bots: PublicBotRecord[]
  projects: ProjectRecord[]
  onOpen: (bot: PublicBotRecord) => void
  onChange: () => void
  /** Choosing notes to consolidate. */
  organizing: boolean
  onOrganized: () => void
  children: (record: MemoryRecord) => ReactNode
}

function Audience({ item, bots, onOpen }: { item: MemoryRecord; bots: PublicBotRecord[]; onOpen?: ListProps['onOpen'] }) {
  const ids = item.scope === 'bot' && !item.dmOnly ? [item.sourceConversationId, item.scopeId] : [item.scopeId]
  return <span className="cete_memory_badges">
    {ids.map(id => {
      const bot = bots.find(b => b.id === id)
      return bot ? <MemoryEntity key={id} bot={bot} onOpen={onOpen} /> : <span key={id}>{id}</span>
    })}
    {item.dmOnly && <span className="cete_hint">{t("DMs only")}</span>}
  </span>
}

/** Notes whose place has at least one other note to combine with. */
function combinable(records: MemoryRecord[]) {
  const counts = new Map<string, number>()
  for (const record of records) {
    const key = consolidationScope(record)
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return records.filter(r => (counts.get(consolidationScope(r) ?? '') ?? 0) > 1)
}

/** Links consolidated notes to their group and leaves out notes a suggestion already shows. */
function arrange({ records, groups, findings }: Pick<ListProps, 'records' | 'groups' | 'findings'>) {
  const byId = new Map(records.map(m => [m.id, m]))
  const current = (sources: { id: string; updatedAtMs: number }[]) => sources.every(s => byId.get(s.id)?.updatedAtMs === s.updatedAtMs)
  const linked = new Map<string, Consolidation>()
  for (const group of groups) if (current(group.sources)) for (const s of group.sources) linked.set(s.id, group)
  const open = findings.filter(f => current(f.sources))
  const covered = new Set(open.flatMap(f => f.sources.map(s => s.id)))
  return { byId, linked, open, covered, free: records.filter(m => !linked.has(m.id) && !covered.has(m.id)) }
}

export function canOrganize(list: Pick<ListProps, 'records' | 'groups' | 'findings'>) {
  return combinable(arrange(list).free).length > 0
}

function Composer({ records, bots, onChange, onClose }: Pick<ListProps, 'records' | 'bots' | 'onChange'> & { onClose: () => void }) {
  const [ids, select] = useState<string[]>([])
  const [summary, setSummary] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const choose = (next: string[]) => {
    select(next)
    setSummary('')
    setError('')
  }
  const available = combinable(records)
  if (!available.length) return null
  const selected = available.filter(m => ids.includes(m.id))
  const scope = selected.length ? consolidationScope(selected[0]!) : undefined
  const exceptions = collectExceptions(selected)
  const ready = !busy && selected.length >= 2 && !!exceptions
  const submit = async (action: 'draft' | 'save') => {
    setBusy(true)
    setError('')
    try {
      const sources = selected.map(({ id, updatedAtMs }) => ({ id, updatedAtMs }))
      if (action === 'draft') {
        const res = await ceteApi.consolidateMemory({ action, sources })
        setSummary(res.summary ?? '')
      } else {
        await ceteApi.consolidateMemory({ action, sources, summary })
        onClose()
        onChange()
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally { setBusy(false) }
  }
  return <section className="cete_cfg_card cete_consolidation">
    <div className="cete_memory_card_head">
      <strong>{t("Consolidate memories")} · {ids.length}/{MAX_SOURCES}</strong>
      <button className="cete_memory_link" type="button" disabled={busy} onClick={onClose}>{t("Cancel")}</button>
    </div>
    <span className="cete_hint">{t("Choose 2–6 memories with the same audience. Confirm to recall them together and preserve the originals and exceptions.")}</span>
    <div className="cete_source_choices">
      {available.filter(m => !scope || consolidationScope(m) === scope).map(m => {
        const checked = ids.includes(m.id)
        return <label key={m.id} data-selected={checked}>
          <input type="checkbox" checked={checked} disabled={busy || (!checked && ids.length >= MAX_SOURCES)}
            onChange={() => choose(checked ? ids.filter(id => id !== m.id) : [...ids, m.id])} />
          <span><Audience item={m} bots={bots} /><RuleText content={m.content} /></span>
        </label>
      })}
    </div>
    <label className="cete_field">
      <span className="cete_label">{t("Common practice")}</span>
      <textarea rows={2} className="cete_textarea" value={summary} maxLength={MAX_SUMMARY} disabled={busy}
        placeholder={t("Write a summary or review a draft by the background model")} onChange={e => setSummary(e.target.value)} />
    </label>
    {/[\r\n]/.test(summary.trim()) && <Notice tone="error">{t("Keep the shared rule on one line.")}</Notice>}
    {exceptions?.length ? <span className="cete_hint">{t("Original exceptions included automatically ({n}).", { n: exceptions.length })}</span> : null}
    {(!exceptions || error) && <Notice tone="error">{!exceptions ? t("Keep only one action for each condition.") : error}</Notice>}
    <div className="cete_memory_actions">
      <button type="button" className="cete_btn" disabled={!ready} onClick={() => void submit('draft')}>{busy ? t("Working…") : t("Generate draft")}</button>
      <button type="button" className="cete_btn cete_btn_primary" disabled={!ready || !summary.trim() || /[\r\n]/.test(summary.trim())}
        onClick={() => void submit('save')}>{t("Confirm summary")}</button>
    </div>
  </section>
}

export function ConsolidatedList({ records, groups, findings, bots, projects, onOpen, onChange, organizing, onOrganized, children }: ListProps) {
  const headings = useId()
  const [error, setError] = useState('')
  const { byId, linked, open, covered, free } = arrange({ records, groups, findings })
  const release = async (id: string) => {
    try {
      setError('')
      await ceteApi.consolidateMemory({ action: 'release', id })
      onChange()
    } catch (err) { setError(err instanceof Error ? err.message : String(err)) }
  }
  const suggestions = open.map(f => {
    const members = f.sources.map(s => byId.get(s.id)!)
    return <FindingCard key={f.id} finding={f} members={members} onChange={onChange}
      audience={<Audience item={members[0]!} bots={bots} onOpen={onOpen} />}>
      {members.map(children)}
    </FindingCard>
  })
  const consolidated = (m: MemoryRecord, group: Consolidation) => {
    const members = group.sources.map(s => byId.get(s.id)!)
    const content = formatRule({ base: group.summary, exceptions: collectExceptions(members) ?? [] })
    return <section key={group.id} className="cete_cfg_card cete_consolidation">
      <div className="cete_memory_card_head">
        <div className="cete_memory_badges">
          <span className="cete_lesson_source"><Icon name="book" size={15} />{t("Shared rule")}</span>
        </div>
        <button type="button" className="cete_memory_link" onClick={() => void release(group.id)}>{t("Ungroup")}</button>
      </div>
      <div className="cete_memory_content"><RuleText content={content} /></div>
      <GroupChecks checks={group.checks} roomId={m.scope === 'room' ? m.scopeId : m.sourceConversationId} />
      <details>
        <summary>{t("View originals ({n})", { n: members.length })}</summary>
        <span className="cete_hint">{t("Editing, pinning or archiving an original ungroups these memories.")}</span>
        {members.map(children)}
      </details>
    </section>
  }
  const shown = new Set<string>()
  const entries: { item: MemoryRecord; value: ReactNode }[] = []
  for (const m of records) {
    if (covered.has(m.id)) continue
    const group = linked.get(m.id)
    if (group && shown.has(group.id)) continue
    if (group) shown.add(group.id)
    entries.push({ item: m, value: group ? consolidated(m, group) : children(m) })
  }
  return <>
    {suggestions.length > 0 && <div className="cete_organization">{suggestions}</div>}
    {organizing && <Composer key={JSON.stringify(free.map(m => [m.id, m.updatedAtMs]))} records={free} bots={bots}
      onChange={onChange} onClose={onOrganized} />}
    {error && <Notice tone="error">{error}</Notice>}
    {groupByPlace(entries).map(({ place, values }) => <section key={place.key} className="cete_memory_place" aria-labelledby={headings + place.key}>
      <PlaceHeading id={headings + place.key} place={place} bots={bots} projects={projects} onOpen={onOpen} />
      {values}
    </section>)}
  </>
}
