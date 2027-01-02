import { Notice } from '../../components/ui/Notice.tsx'
import { RuleText } from './LessonRule.tsx'
import { SupportLabel } from './MemoryDetails.tsx'
import { LifetimeBadge } from './MemoryLifetime.tsx'
import { useEffect, useId, useState } from 'react'
import type { MemoryRecord, PublicBotRecord } from '@cete/contracts/types.ts'
import { ceteApi } from '../../api/index.ts'
import { displayError, t } from '../../i18n/index.ts'
import { lessonLabel } from './LessonOrigin.tsx'
import { TYPE_LABELS } from './labels.ts'
import { MemorySuggestionList } from './MemorySuggestion.tsx'
import { projectLabel, useProjects } from '../workspace/projects.ts'

interface Props {
  kind: 'room' | 'bot'
  targetId?: string
  bots: PublicBotRecord[]
  enabled: boolean
  setEnabled: (enabled: boolean) => void
  note: string
  setNote: (note: string) => void
  onResolved?: () => void
}

export function EditorMemory({ kind, targetId, bots, enabled, setEnabled, note, setNote, onResolved }: Props) {
  const room = kind === 'room'
  const infoId = useId()
  const noteId = useId()
  const projects = useProjects()
  const [revision, setRevision] = useState(0)
  const [records, setRecords] = useState<MemoryRecord[]>()
  const [error, setError] = useState('')
  useEffect(() => {
    if (!targetId) return
    let current = true
    setError('')
    const filter = { scope: kind, scopeId: targetId }
    void Promise.all([
      ceteApi.listMemories({ ...filter, status: 'pending' }),
      ceteApi.listMemories({ ...filter, status: 'active', limit: 10 }),
    ]).then(([pending, active]) => {
      if (current) setRecords([...pending.memories, ...active.memories].filter(m =>
        m.scope === kind && m.scopeId === targetId && (m.expiresAtMs == null || m.expiresAtMs > Date.now())))
    }).catch(err => { if (current) setError(displayError(err)) })
    return () => { current = false }
  }, [kind, targetId, revision])

  const pending = records?.filter(m => m.status === 'pending') ?? []
  const active = records?.filter(m => m.status === 'active' &&
    !pending.some(p => p.suggestedAction !== 'add' && p.targetMemoryId === m.id && !!p.dmOnly === !!m.dmOnly &&
      (!p.previousContent || p.previousContent === m.content) &&
      (p.suggestedAction === 'archive' || p.content !== m.content))).slice(0, 3) ?? []
  const toggle = room ? t("Allow members to use their own memory") : t("Use standing instructions")
  const limit = room ? 8000 : 16000
  const control = (
    <div className="cete_memory_control">
      <div>
        <strong>{toggle}</strong>
        <div id={infoId} className="cete_hint">{room
          ? t("Applies to this room only. DM-only memories always stay private.")
          : t("Applies only to the text below, in DMs and in rooms that allow members' own memory.")}</div>
      </div>
      <button type="button" role="switch" className="cete_memory_switch" aria-label={toggle}
        aria-describedby={infoId} aria-checked={enabled} onClick={() => setEnabled(!enabled)} />
    </div>
  )
  return (
    <div className="cete_editor_memory">
      {!room && control}
      <div className="cete_field">
        <div className="cete_memory_line">
          <label htmlFor={noteId}>{room ? t("Room notes") : t("Standing instructions")}</label>
          <span className="cete_hint">{note.length} / {limit}</span>
        </div>
        <textarea id={noteId} className="cete_textarea" maxLength={limit} value={note}
          onChange={e => setNote(e.target.value)} rows={2}
          placeholder={room ? t("Record the room goal, constraints, stack, or output rules. Every member uses them when replying…") : t("Add lasting rules that apply only to this agent…")} />
        {room ? <span className="cete_hint">{t("Shared with all members, including workers and reviewers.")}</span>
          : !enabled && <span className="cete_hint">{t("You can edit and save the text while it is off. Enable it to use it.")}</span>}
      </div>
      {room && control}
      {targetId && <section className="cete_memory_records">
        {error ? <Notice tone="error">{error}</Notice> : !records ? <div className="cete_hint">{t("Loading…")}</div> : <>
          {!!pending.length && <>
            <div className="cete_memory_line"><strong>{t("Pending")}</strong><span className="cete_hint">{t("Confirmations and dismissals take effect immediately")}</span></div>
            <MemorySuggestionList suggestions={pending} bots={bots} onResolved={() => {
              setRevision(n => n + 1)
              onResolved?.()
            }} />
          </>}
          <strong>{room ? t("Room records") : t("Agent experience")}</strong>
          <div className="cete_hint">{room ? t("Used only in this room when relevant. Manage all records in Memory Center.") : t("Used independently of standing instructions when relevant. Manage all records in Memory Center.")}</div>
          {active.map(m => <div className="cete_memory_entry" key={m.id}>
            <span className="cete_chip">{m.lessonKind ? lessonLabel(m.lessonKind) : TYPE_LABELS[m.type]}</span>
            <span>{m.lessonKind ? <RuleText content={m.content} /> : m.content}
              {m.lessonKind && !room && !m.dmOnly && <span className="cete_chip">
                {t("Only in {room}", { room: bots.find(b => b.id === m.sourceConversationId)?.name ?? t("Original room") })}
              </span>}
              <SupportLabel item={m} /> <LifetimeBadge item={m} />
              {m.projectId && <span className="cete_chip">{projectLabel(projects, m.projectId)}</span>}
              {m.dmOnly && <span className="cete_chip">{t("DMs only")}</span>}</span>
          </div>)}
          {!active.length && <div className="cete_hint">{t("No available records")}</div>}
        </>}
      </section>}
    </div>
  )
}
