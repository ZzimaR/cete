import { Notice } from '../../components/ui/Notice.tsx'
import { Tabs } from '../../components/ui/Tabs.tsx'
import { t } from '../../i18n/index.ts'
import React, { useEffect, useState } from 'react'
import type { PublicBotRecord } from '@cete/contracts/types.ts'
import { ceteApi } from '../../api/index.ts'
import { Dialog, DialogHead } from '../../components/ui/Dialog.tsx'
import { TagChipsInput } from '../../components/ui/ui.tsx'

export interface SaveSkillModalProps {
  conversation: PublicBotRecord
  sessionId?: string
  messageId?: string
  fallbackText: string
  onClose: () => void
  onSaved: () => Promise<void> | void
}

export function SaveSkillModal({ conversation, sessionId, messageId, fallbackText, onClose, onSaved }: SaveSkillModalProps) {
  const [scope, setScope] = useState<'turn' | 'recent3'>('turn')
  const [loading, setLoading] = useState(true)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [triggers, setTriggers] = useState<string[]>([])
  const [tags, setTags] = useState<string[]>([])
  const [instructions, setInstructions] = useState('')
  const [outputFormat, setOutputFormat] = useState('')
  const [validationText, setValidationText] = useState('')
  const [bindToCurrentBot, setBindToCurrentBot] = useState(conversation.kind === 'bot')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const ac = new AbortController()
    setLoading(true)
    setError('')
    void ceteApi.draftSkill({ botId: conversation.id, sessionId, messageId, scope }, ac.signal)
      .then(draft => {
        if (ac.signal.aborted) return
        setName(draft.name)
        setDescription(draft.description)
        setTriggers(draft.triggers)
        setTags(draft.tags)
        setInstructions(draft.instructions)
        setOutputFormat(draft.outputFormat)
        setValidationText(draft.validation.join('\n'))
      })
      .catch(err => {
        if (ac.signal.aborted) return
        setError(t("Could not draft automatically (you can still edit manually): {error}", { error: err instanceof Error ? err.message : String(err) }))
        setInstructions(fallbackText.slice(0, 4000))
      })
      .finally(() => {
        if (!ac.signal.aborted) setLoading(false)
      })
    return () => ac.abort()
  }, [conversation.id, sessionId, messageId, scope, fallbackText])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim() || !instructions.trim()) return
    setSaving(true)
    setError('')
    try {
      const saved = await ceteApi.saveSkill({
        name: name.trim(),
        description: description.trim(),
        instructions: instructions.trim(),
        triggers,
        tags,
        outputFormat: outputFormat.trim() || undefined,
        validation: validationText.split('\n').map(s => s.trim()).filter(Boolean),
        source: 'learned',
      })
      if (bindToCurrentBot && conversation.kind === 'bot') {
        const existingBindings = conversation.skillBindings ?? (conversation.skillIds ?? []).map(skillId => ({ skillId, mode: 'always' as const }))
        const nextBindings = existingBindings.some(b => b.skillId === saved.id)
          ? existingBindings
          : [...existingBindings, { skillId: saved.id, mode: 'auto' as const }]
        await ceteApi.saveBot({
          id: conversation.id,
          name: conversation.name,
          skillBindings: nextBindings,
        })
      }
      await onSaved()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog className="cete_workspace_modal" label={t("Create skill from session")} busy={saving} onClose={onClose}>
      <form onSubmit={handleSubmit}>
        <DialogHead title={t("Create skill from session")} busy={saving} onClose={onClose} />
        <div className="cete_modal_body">
          <div className="cete_field">
            <span className="cete_label">{t("Extract from")}</span>
            <Tabs kind="choice" label={t("Extract from")} value={scope} onChange={setScope} disabled={loading}
              items={[{ id: 'turn', label: t("Current task (recommended)") }, { id: 'recent3', label: t("Last 3 turns") }]} />
          </div>
          {loading ? (
            <p className="cete_hint" role="status">{t("Possible secrets were redacted locally. Drafting a reusable skill from the selected session…")}</p>
          ) : null}
          {error ? <Notice tone="error">{error}</Notice> : null}
          <fieldset className="cete_extensions" disabled={loading || saving}>
          <div className="cete_field_grid">
            <label className="cete_field">
              {t("Skill name")}
              <input className="cete_input" required maxLength={80} value={name} onChange={e => setName(e.target.value)} placeholder={t("For example: competitor analysis report")} />
            </label>
            <label className="cete_field">
              {t("When to use")}
              <input className="cete_input" maxLength={200} value={description} onChange={e => setDescription(e.target.value)} placeholder={t("When to use this skill")} />
            </label>
          </div>
          <div className="cete_field_grid">
            <div className="cete_field">
              <span className="cete_label">{t("Trigger keywords")}</span>
              <TagChipsInput
                ariaLabel={t("Trigger keywords")}
                values={triggers}
                onChange={setTriggers}
                placeholder={t("e.g. competitors, market research (Enter to add)")}
              />
            </div>
            <div className="cete_field">
              <span className="cete_label">{t("Tags")}</span>
              <TagChipsInput
                ariaLabel={t("Tags")}
                values={tags}
                onChange={setTags}
                placeholder={t("e.g. product, analysis (Enter to add)")}
              />
            </div>
          </div>
          <label className="cete_field">
            {t("Steps and methods")}
            <textarea className="cete_textarea" required rows={6} maxLength={24000} value={instructions} onChange={e => setInstructions(e.target.value)} />
          </label>
          <div className="cete_field_grid">
            <label className="cete_field">
              {t("Output format (optional)")}
              <textarea className="cete_textarea" rows={2} value={outputFormat} onChange={e => setOutputFormat(e.target.value)} />
            </label>
            <label className="cete_field">
              {t("Checks (optional, one per line)")}
              <textarea className="cete_textarea" rows={2} value={validationText} onChange={e => setValidationText(e.target.value)} />
            </label>
          </div>
          {conversation.kind === 'bot' ? (
            <label className="cete_member_row">
              <input type="checkbox" checked={bindToCurrentBot} onChange={e => setBindToCurrentBot(e.target.checked)} />
              {t("Also enable for {name} with automatic matching", { name: conversation.name })}
            </label>
          ) : null}
          </fieldset>
        </div>
        <div className="cete_modal_foot">
          <button type="button" className="cete_btn cete_btn_subtle" disabled={saving} onClick={onClose}>{t("Cancel")}</button>
          <button type="submit" className="cete_btn cete_btn_primary" disabled={saving || loading || !name.trim() || !instructions.trim()}>
            {saving ? t("Saving...") : t("Save skill")}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
