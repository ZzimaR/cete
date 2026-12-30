import { Notice } from '../../components/ui/Notice.tsx'
import { formatRule, readRule } from '@cete/contracts/lesson-rules.ts'
import { RuleEditor, ruleError, RuleText } from './LessonRule.tsx'
import { MemoryDiff } from './MemoryDetails.tsx'
import { displayRosterName, localize, t } from '../../i18n/index.ts'
import { useState } from 'react'
import type { ProjectRecord } from '@cete/contracts/projects.ts'
import type { MemoryRecord, MemoryScope, PublicBotRecord } from '@cete/contracts/types.ts'
import { ceteApi } from '../../api/index.ts'
import { LessonOrigin } from './LessonOrigin.tsx'
import { Icon } from '../../components/ui/icons.tsx'
import { projectLabel, useProjects } from '../workspace/projects.ts'

export interface MemorySuggestionListProps {
  suggestions: MemoryRecord[]
  bots: PublicBotRecord[]
  onResolved: () => void
}

const SCOPE_LABELS: Record<MemoryScope, string> = localize({
  user: 'Global preferences',
  bot: 'Agent memory',
  room: 'Room memory',
})

function SuggestionCard({ item, bots, projects, onResolved }: {
  item: MemoryRecord
  bots: PublicBotRecord[]
  projects: ProjectRecord[]
  onResolved: () => void
}) {
  const [editing, setEditing] = useState(false)
  const [onlyHere, setOnlyHere] = useState(true)
  const [text, setText] = useState(item.content)
  const [rule, setRule] = useState(() => item.lessonKind ? readRule(item.content) : undefined)
  const content = rule ? formatRule(rule) : text
  const invalid = rule ? Boolean(ruleError(rule)) : !content.trim()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const action = item.suggestedAction ?? 'add'
  const alternatives = action === 'add' && !!item.targetMemoryId && !!item.previousContent
  const project = item.projectId ? projectLabel(projects, item.projectId) : ''
  // Comes from a restored backup.
  const lostProject = Boolean(item.projectId) && !projects.some(({ id }) => id === item.projectId)
  const owner = bots.find(b => b.id === item.scopeId)
  const targetName = item.scope === 'user'
    ? t("All agents")
    : owner ? displayRosterName(owner) : SCOPE_LABELS[item.scope]

  const title = action === 'update' || action === 'merge'
    ? t("An existing memory needs an update")
    : action === 'archive'
      ? t("Archive this outdated memory")
      : alternatives ? t("Similar memory found") : t("Something here is worth remembering")

  const approveLabel = action === 'update' || action === 'merge'
    ? t("Update")
    : action === 'archive'
      ? t("confirm::Archive")
      : alternatives ? t("Keep both") : item.lessonKind ? t("Remember") : t("Add as new")

  const handleConfirm = async (decision: 'approve' | 'dismiss' | 'replace') => {
    setBusy(true)
    setError('')
    try {
      const res = await ceteApi.confirmMemory({
        id: item.id,
        action: decision,
        ...(decision === 'approve' && (!onlyHere || lostProject) && { projectId: null }),
        ...(decision !== 'dismiss' && content.trim() !== item.content.trim() ? { content: content.trim() } : {}),
      })
      if (res.stale) {
        setError(res.reason || t("This memory was edited or archived after the suggestion was created. Check the latest version, or dismiss this suggestion."))
        return
      }
      onResolved()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="cete_mem_suggest" data-action={action}>
      <div className="cete_mem_suggest_head">
        <span className="cete_mem_suggest_title">
          {item.lessonKind ? <LessonOrigin item={item} bots={bots} /> : <>
          <Icon name="brain" size={14} />
          <strong>{title}</strong>
          <span className="cete_chip">{item.scope === 'bot'
            ? item.dmOnly ? t("DMs only") : t("DM and rooms")
            : SCOPE_LABELS[item.scope]} · {targetName}{project && ' · ' + project}</span>
          </>}
        </span>
      </div>

      {item.lessonKind && <div className="cete_hint">{t("Feedback saved. Confirm to use it as a lasting lesson.")}</div>}
      {item.suggestedPinned !== undefined ? <div className="cete_hint">{t("This will {action} the memory.", { action: item.suggestedPinned ? t("Pin") : t("Unpin") })}</div> : null}
      {item.previousContent && <MemoryDiff item={item} content={content} />}

      {!alternatives && item.previousContent && (action === 'archive' || item.content !== item.previousContent) ? (
        <div className="cete_hint">{t("The original is on hold during review. Dismiss to restore it.")}</div>
      ) : null}

      {editing && rule ? <RuleEditor rule={rule} onChange={setRule} /> : editing ? (
        <textarea
          className="cete_textarea"
          rows={2}
          value={content}
          onChange={e => setText(e.target.value)}
        />
      ) : !item.previousContent ? (
        <div className="cete_mem_suggest_body">{rule ? <RuleText content={content} /> : content}</div>
      ) : null}

      {lostProject ? <div className="cete_hint">{t("Used in one project that is not on this computer. If you confirm, it applies to all projects.")}</div>
        : project && action === 'add' && <label className="cete_member_row">
        <input type="checkbox" checked={onlyHere} disabled={busy} onChange={e => setOnlyHere(e.target.checked)} />
        {t("Use only in the project {name}", { name: project })}
      </label>}

      {error ? <Notice tone="error">{error}</Notice> : null}

      <div className="cete_mem_suggest_acts">
        {alternatives && <button type="button" className="cete_btn" disabled={busy || invalid}
          onClick={() => void handleConfirm('replace')}>{t("Replace original")}</button>}
        <button type="button" className="cete_btn" disabled={busy} onClick={() => void handleConfirm('dismiss')}>
          {t("Ignore")}
        </button>
        {action !== 'archive' ? (
          <button type="button" className="cete_btn" disabled={busy || (editing && invalid)} onClick={() => setEditing(v => !v)}>
            {editing ? t("Done editing") : t("Edit")}
          </button>
        ) : null}
        <button
          type="button"
          className={alternatives ? 'cete_btn' : 'cete_btn cete_btn_primary'}
          disabled={busy || (action !== 'archive' && invalid)}
          onClick={() => void handleConfirm('approve')}
        >
          {busy ? t("Working...") : approveLabel}
        </button>
      </div>
    </div>
  )
}

export function MemorySuggestionList({ suggestions, bots, onResolved }: MemorySuggestionListProps) {
  const projects = useProjects()
  if (suggestions.length === 0) return null
  return (
    <div className="cete_mem_suggest_list" aria-label={t("Memory suggestion")}>
      {suggestions.slice(0, 3).map(item => (
        <SuggestionCard key={item.id} item={item} bots={bots} projects={projects} onResolved={onResolved} />
      ))}
    </div>
  )
}
