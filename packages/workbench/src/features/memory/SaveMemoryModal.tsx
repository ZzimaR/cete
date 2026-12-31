import { Notice } from '../../components/ui/Notice.tsx'
import { audienceText } from './MemoryStart.tsx'
import { displayBotName, t } from '../../i18n/index.ts'
import React, { useState } from 'react'
import type { MemoryScope, MemoryType, PublicBotRecord } from '@cete/contracts/types.ts'
import { canBelongToProject } from '@cete/contracts/projects.ts'
import { ceteApi } from '../../api/index.ts'
import { projectAt, projectLabel, useProjects } from '../workspace/projects.ts'
import { Dialog, DialogHead } from '../../components/ui/Dialog.tsx'
import { Icon } from '../../components/ui/icons.tsx'
import { CeteSelect, TagChipsInput } from '../../components/ui/ui.tsx'
import { avatarFor } from '../../components/avatars/avatars.tsx'

export interface SaveMemoryModalProps {
  initialContent: string
  conversation: PublicBotRecord
  /** The folder of the open session. */
  folder?: string
  sessionScoped?: boolean
  sourceSessionId?: string
  sourceMessageId?: string
  bots: PublicBotRecord[]
  onClose: () => void
  onSaved: (name: string) => void
}

export function SaveMemoryModal({ initialContent, conversation, folder, sessionScoped, sourceSessionId, sourceMessageId, bots, onClose, onSaved }: SaveMemoryModalProps) {
  const [scopeId, setScopeId] = useState(conversation.id)
  const [dmOnly, setDmOnly] = useState(true)
  const target = bots.find(b => b.id === scopeId)
  const scope: MemoryScope = target?.kind ?? 'user'
  const localNote = scope === 'bot' && scopeId === conversation.id && dmOnly && (sourceMessageId || sourceSessionId)
  const sharing = scopeId !== conversation.id || (scope === 'bot' && !dmOnly)
  const key = JSON.stringify([scopeId, dmOnly])
  const empty = {
    type: (scope === 'room' ? 'decision' : 'preference') as MemoryType,
    content: sharing ? '' : initialContent, rationale: '', revisit: '',
    pinned: false, importance: 3, tags: [] as string[],
    /** Unset until chosen. A preference is rarely about one project, anything else usually is. */
    onlyHere: undefined as boolean | undefined,
  }
  // Preserve a separate unsaved draft for each audience, including DM-only.
  const [drafts, setDrafts] = useState<Record<string, typeof empty>>({})
  const { type, content, rationale, revisit, pinned, importance, tags } = drafts[key] ?? empty
  const edit = (change: Partial<typeof empty>) => {
    setDrafts(prev => ({ ...prev, [key]: { ...(prev[key] ?? empty), ...change } }))
  }
  const projects = useProjects()
  const project = !sharing && canBelongToProject({ scope, dmOnly }) ? projectAt(projects, folder) : undefined
  const onlyHere = !!project && (drafts[key]?.onlyHere ?? type !== 'preference')
  const roomDecision = scope === 'room' && type === 'decision'
  const savedText = roomDecision ? [
    content.trim(),
    rationale.trim() && t("Rationale: {text}", { text: rationale.trim() }),
    revisit.trim() && t("Revisit when: {text}", { text: revisit.trim() }),
  ].filter(Boolean).join('\n') : content.trim()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  function resetAudience(id: string, privateOnly: boolean) {
    setScopeId(id)
    setDmOnly(privateOnly)
    setError('')
  }

  const tooLong = savedText.length > 4000
  const canSave = !saving && !!content.trim() && !tooLong && (!scopeId || !!target)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!canSave) return
    setSaving(true)
    setError('')
    try {
      await ceteApi.saveMemory({
        scope,
        ...(scope !== 'user' ? { scopeId } : {}),
        ...(scope === 'bot' ? { dmOnly } : {}),
        ...(onlyHere && { projectId: project!.id }),
        type,
        content: savedText,
        tags,
        importance,
        pinned,
        ...(!sharing && { sourceMessageId, sourceSessionId, sourceConversationId: conversation.id }),
      })
      onSaved(target ? displayBotName(target.id, target.name) : t("Global preferences"))
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog className="cete_save_memory" label={t("Save as memory")} busy={saving} onClose={onClose}>
      <form onSubmit={handleSubmit}>
        <DialogHead title={<><Icon name="brain" size={18} />{t("Save as memory")}</>} busy={saving} onClose={onClose} />
        <div className="cete_modal_body" inert={saving || undefined}>
          <div className="cete_field_grid">
            <div className="cete_field">
              <span className="cete_label">{t("Save to")}</span>
              <CeteSelect
                ariaLabel={t("Save to")}
                value={scopeId}
                onChange={id => { if (id !== scopeId) resetAudience(id, true) }}
                options={[
                  ...bots.map(b => ({
                    value: b.id,
                    label: b.kind === 'room' ? t("Room · {name}", { name: b.name }) : t("Agent · {name}", { name: displayBotName(b.id, b.name) }),
                    leading: avatarFor(b, 20),
                  })),
                  { value: '', label: t("Global preferences (all agents)") },
                ]}
              />
            </div>
            <div className="cete_field">
              <span className="cete_label">{t("Type")}</span>
              <CeteSelect
                ariaLabel={t("Memory type")}
                value={type}
                onChange={v => edit({ type: v as MemoryType })}
                options={[
                  { value: 'preference', label: t("Preference") },
                  { value: 'fact', label: t("Fact") },
                  { value: 'decision', label: t("Decision") },
                  { value: 'constraint', label: t("Constraint") },
                  { value: 'summary', label: t("Summary") },
                ]}
              />
            </div>
          </div>
          {scope === 'bot' && (
            <label className="cete_member_row">
              <input type="checkbox" checked={dmOnly} onChange={e => resetAudience(scopeId, e.target.checked)} />
              {t("Use only in your own DM with this agent")}
            </label>
          )}
          {project && <label className="cete_member_row">
            <input type="checkbox" checked={onlyHere} onChange={e => edit({ onlyHere: e.target.checked })} />
            {t("Use only in the project {name}", { name: projectLabel(projects, project.id) })}
          </label>}
          <div className="cete_audience">{localNote && sessionScoped
            ? t("Only this session. To reuse a note in other DMs with this agent, add it in Memory and choose DMs only.")
            : scope === 'bot' && !dmOnly
            ? t("This agent can also use this memory in rooms and when answering other agents.") : audienceText(scope, target, dmOnly)}</div>
          <label className="cete_field">
            <span className="cete_label">{sharing ? t("Conclusion to share") : t("Memory content")}</span>
            {sharing && <span className="cete_hint">{t("Include only what the recipient may use. The original message and later edits stay separate.")}</span>}
            <textarea className="cete_textarea" rows={4} data-autofocus required value={content}
              placeholder={t("What should be remembered next time?")} onChange={e => edit({ content: e.target.value })} />
          </label>
          {roomDecision && <details>
            <summary><Icon name="chevronRight" size={14} />{t("Add a reason and when to reconsider")}</summary>
            <div className="cete_field_grid">
              <label className="cete_field">{t("Why was this decided?")}
                <textarea className="cete_textarea" rows={2} value={rationale}
                  placeholder={t("For example, all existing tests pass")} onChange={e => edit({ rationale: e.target.value })} />
              </label>
              <label className="cete_field">{t("When should this be reconsidered?")}
                <textarea className="cete_textarea" rows={2} value={revisit}
                  placeholder={t("For example, a new failure appears")} onChange={e => edit({ revisit: e.target.value })} />
              </label>
            </div>
            <div className="cete_hint">{t("Saved with the decision and visible to members of the selected room.")}</div>
          </details>}
          <details>
            <summary><Icon name="chevronRight" size={14} />{t("Tags and priority")}</summary>
            <div className="cete_field_grid">
              <div className="cete_field">
                <span className="cete_label">{t("Tags (optional)")}</span>
                <TagChipsInput key={key}
                  ariaLabel={t("Tags")}
                  values={tags}
                  onChange={tags => edit({ tags })}
                  placeholder={t("e.g. preference, rules (Enter to add)")}
                />
              </div>
              <div className="cete_field">
                <span className="cete_label">{t("Importance")}</span>
                <CeteSelect
                  ariaLabel={t("Importance")}
                  value={String(importance)}
                  onChange={v => edit({ importance: Number(v) })}
                  options={[t("1 · Reference"), t("2 · Low"), t("3 · Normal"), t("4 · Important"), t("5 · Core")].map((label, i) => ({
                    value: String(i + 1), label,
                  }))}
                />
              </div>
            </div>
            <label className="cete_member_row">
              <input type="checkbox" checked={pinned} onChange={e => edit({ pinned: e.target.checked })} />
              {t("Pin for priority loading")}
            </label>
          </details>
        </div>
        <div className="cete_modal_foot">
          <div className="cete_modal_foot_start">
            {error || tooLong
              ? <Notice tone="error">{tooLong ? t("Memory text must be at most 4,000 characters.") : error}</Notice>
              : <span className="cete_hint">{savedText.length} / 4000</span>}
          </div>
          <button type="button" className="cete_btn cete_btn_subtle" disabled={saving} onClick={onClose}>{t("Cancel")}</button>
          <button type="submit" className="cete_btn cete_btn_primary" disabled={!canSave}>
            {saving ? t("Saving...") : sharing && roomDecision ? t("Save as room decision") : t("Save memory")}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
