import { Notice } from '../../components/ui/Notice.tsx'
import { useState, type ReactNode } from 'react'
import { collectExceptions, MAX_SUMMARY, type ConsolidationCheck, type Finding } from '@cete/contracts/consolidation.ts'
import { formatRule } from '@cete/contracts/lesson-rules.ts'
import type { MemoryRecord } from '@cete/contracts/types.ts'
import { ceteApi } from '../../api/index.ts'
import { getLocale, t } from '../../i18n/index.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { ReviewHistory } from './LessonOrigin.tsx'
import { RuleText } from './LessonRule.tsx'

export function FindingCard({ finding, members, audience, children, onChange }: {
  finding: Finding
  members: MemoryRecord[]
  audience: ReactNode
  children: ReactNode
  onChange: () => void
}) {
  const [summary, setSummary] = useState(finding.text)
  const [expanded, setExpanded] = useState(false)
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const conflict = finding.kind === 'conflict'
  const exceptions = collectExceptions(members)
  const submit = async (accept: boolean) => {
    setBusy(true)
    setError('')
    try {
      await ceteApi.consolidateMemory(accept
        ? { action: 'save', sources: finding.sources, summary }
        : { action: 'dismiss', id: finding.id })
      onChange()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally { setBusy(false) }
  }

  return <section className="cete_cfg_card cete_consolidation cete_finding" data-kind={finding.kind}>
    <div className="cete_memory_card_head">
      <div className="cete_memory_badges">
        <span className="cete_lesson_source">
          <Icon name={conflict ? 'layers' : 'sparkle'} size={15} />
          {conflict ? t("Possible conflict") : t("Suggested summary")}
        </span>
        {audience}
      </div>
      <span className="cete_hint">{conflict ? t("Recall paused") : t("Not applied")}</span>
    </div>
    {conflict ? <>
      <div className="cete_memory_content">{finding.text}</div>
      <div className="cete_conflicting_notes">
        {members.map(m => <div key={m.id}><RuleText content={m.content} /></div>)}
      </div>
      <span className="cete_hint">{t("Open the originals to edit or archive outdated notes. Resume recall if both apply.")}</span>
    </> : <>
      {editing && <label className="cete_field">
        <span className="cete_label">{t("Common practice")}</span>
        <input className="cete_input" value={summary} maxLength={MAX_SUMMARY} disabled={busy}
          onChange={e => setSummary(e.target.value)} />
      </label>}
      <div className="cete_memory_content">
        <RuleText content={formatRule({ base: summary, exceptions: exceptions ?? [] })} />
      </div>
    </>}
    {error && <Notice tone="error">{error}</Notice>}
    <div className="cete_finding_footer">
      <details onToggle={e => setExpanded(e.currentTarget.open)}>
        <summary>{t("View originals ({n})", { n: members.length })}</summary>
        {expanded && children}
      </details>
      <div className="cete_memory_actions">
        {!conflict && <>
          <button className="cete_memory_link" type="button" disabled={busy} onClick={() => void submit(false)}>{t("Ignore")}</button>
          <button className="cete_btn" type="button" disabled={busy} onClick={() => setEditing(!editing)}>
            {editing ? t("Done editing") : t("Edit draft")}
          </button>
        </>}
        <button type="button" className={conflict ? 'cete_btn' : 'cete_btn cete_btn_primary'}
          disabled={busy || (!conflict && (!exceptions || !summary.trim()))} onClick={() => void submit(!conflict)}>
          {conflict ? t("memory::Keep both") : t("Apply summary")}
        </button>
      </div>
    </div>
  </section>
}

export function GroupChecks({ checks = [], roomId }: { checks?: ConsolidationCheck[]; roomId?: string }) {
  const [open, setOpen] = useState<string>()
  const challenged = checks.some(c => c.outcome === 'challenged')
  if (!checks.length) return <span className="cete_hint">{t("Awaiting evidence from future tasks")}</span>
  return <div className="cete_group_checks" data-challenged={challenged}>
    <strong>{challenged ? t("A review raised concerns. Summary paused, originals in use.") : t("Supported by independent reviews ({n})", { n: checks.length })}</strong>
    <details>
      <summary>{t("Review evidence")}</summary>
      {checks.map(c => <div key={c.taskId}>
        <button className="cete_memory_link" type="button" aria-expanded={open === c.taskId}
          onClick={() => setOpen(open === c.taskId ? undefined : c.taskId)}>
          {c.outcome === 'supported' ? t("evidence::Supported") : t("Needs review")} · {c.taskId} · {new Date(c.atMs).toLocaleDateString(getLocale())}
        </button>
        {open === c.taskId && <ReviewHistory taskId={c.taskId} conversationId={roomId} ownerId={c.ownerId} />}
      </div>)}
    </details>
  </div>
}
