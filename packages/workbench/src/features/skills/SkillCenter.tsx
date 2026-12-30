import { Notice } from '../../components/ui/Notice.tsx'
import { Tabs } from '../../components/ui/Tabs.tsx'
import { getLocale, localize, t } from '../../i18n/index.ts'
import React, { useMemo, useState } from 'react'
import type { PublicBotRecord, SkillRecord, SkillSource } from '@cete/contracts/types.ts'
import { SKILL_TEMPLATES, type SkillTemplate } from './templates.ts'
import { ceteApi, type SkillSavePayload } from '../../api/index.ts'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog.tsx'
import { Icon } from '../../components/ui/icons.tsx'
import { TagChipsInput } from '../../components/ui/ui.tsx'
import { avatarFor } from '../../components/avatars/avatars.tsx'

export interface SkillCenterProps {
  skills: SkillRecord[]
  bots: PublicBotRecord[]
  onChanged: () => Promise<void> | void
}

type SourceFilter = 'all' | SkillSource

const SOURCE_LABELS: Record<SkillSource, string> = localize({
  builtin: 'Built-in',
  manual: 'Created manually',
  learned: 'From a session',
  imported: 'Import',
})

/** One tab of the plugin page. */
export function SkillCenter({ skills, bots, onChanged }: SkillCenterProps) {
  const [filter, setFilter] = useState<SourceFilter>('all')
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<SkillSavePayload | null>(null)
  const [validationText, setValidationText] = useState('')
  const [importOpen, setImportOpen] = useState(false)
  const [importText, setImportText] = useState('')
  const [importOverwrite, setImportOverwrite] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [removeTarget, setRemoveTarget] = useState<SkillRecord | null>(null)

  const botsBySkill = useMemo(() => {
    const map = new Map<string, PublicBotRecord[]>()
    for (const bot of bots) {
      if (bot.kind !== 'bot') continue
      for (const sid of bot.skillIds ?? []) {
        const list = map.get(sid)
        if (list) list.push(bot)
        else map.set(sid, [bot])
      }
    }
    return map
  }, [bots])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return skills.filter(s => {
      if (filter !== 'all' && (s.source ?? 'manual') !== filter) return false
      if (!q) return true
      return (
        s.name.toLowerCase().includes(q)
        || s.description.toLowerCase().includes(q)
        || (s.tags ?? []).some(t => t.toLowerCase().includes(q))
        || (s.triggers ?? []).some(t => t.toLowerCase().includes(q))
      )
    })
  }, [skills, filter, query])

  const existingNames = useMemo(() => new Set(skills.map(s => s.name.toLowerCase())), [skills])
  const templates = SKILL_TEMPLATES.map(item => ({
    // A template added in the other language is still the same template.
    installed: [item.name, t(item.name)].some(name => existingNames.has(name.toLowerCase())),
    id: item.id, name: t(item.name), category: t(item.category), description: t(item.description), instructions: t(item.instructions),
  })).filter(item =>
    [item.name, item.description, item.category].some(value => value.toLowerCase().includes(query.trim().toLowerCase())))
  const showTemplates = (filter === 'all' || filter === 'builtin') && !!templates.length && !editing && !importOpen

  const openNew = () => {
    setValidationText('')
    setEditing({
      name: '',
      description: '',
      instructions: '',
      triggers: [],
      tags: [],
      outputFormat: '',
      validation: [],
      source: 'manual',
    })
  }

  const installTemplate = async (tpl: SkillTemplate) => {
    setSaving(true)
    setError('')
    try {
      await ceteApi.saveSkill({
        name: tpl.name,
        description: tpl.description,
        instructions: tpl.instructions,
        tags: [tpl.category],
        triggers: [tpl.name, tpl.category],
        source: 'builtin',
      })
      await onChanged()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editing || !editing.name.trim() || !editing.instructions.trim()) return
    setSaving(true)
    setError('')
    try {
      await ceteApi.saveSkill({
        ...editing,
        validation: validationText.split('\n').map(s => s.trim()).filter(Boolean),
      })
      setEditing(null)
      setValidationText('')
      await onChanged()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (skill: SkillRecord) => {
    setSaving(true)
    setError('')
    try {
      await ceteApi.deleteSkill(skill.id)
      setRemoveTarget(null)
      await onChanged()
    } catch (err) {
      setRemoveTarget(null)
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  const handleImport = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!importText.trim()) return
    setSaving(true)
    setError('')
    try {
      await ceteApi.importSkillMarkdown(importText, importOverwrite)
      setImportOpen(false)
      setImportText('')
      await onChanged()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  const handleExport = async (skill: SkillRecord) => {
    setError('')
    try {
      const { fileName, markdown } = await ceteApi.exportSkillMarkdown(skill.id)
      const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = fileName
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const handleRollback = async (skill: SkillRecord, targetVersion: number) => {
    setSaving(true)
    setError('')
    try {
      await ceteApi.rollbackSkill(skill.id, targetVersion)
      await onChanged()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  const actions = <>
    <button type="button" className="cete_btn" onClick={() => { setImportOpen(v => !v); setEditing(null) }}>
      {t("Import SKILL.md")}
    </button>
    <button type="button" className="cete_btn cete_btn_primary" onClick={() => { setImportOpen(false); openNew() }}>
      <Icon name="plus" size={14} /> {t("Create skill")}
    </button>
  </>
  return (
    <div className="cete_center_view" data-embedded="">
      <div className="cete_center_intro">
        <p className="cete_hint">{t("Capture reusable ways of working. Skills can be always on, matched automatically or called by hand. Type / in the message box to call one.")}</p>
        {actions}
      </div>
      <div className="cete_center_toolbar">
        <Tabs label={t("Filter by skill source")} value={filter} onChange={setFilter} items={[
          { id: 'all', label: `${t("All")} (${skills.length})` }, { id: 'manual', label: t("Created manually") },
          { id: 'learned', label: t("From a session") }, { id: 'imported', label: t("Import") }, { id: 'builtin', label: t("Built-in") },
        ]} />
        <div className="cete_center_filters">
          <input
            className="cete_input"
            type="search"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder={t("Search names, triggers, or tags...")}
            aria-label={t("Search skills")}
          />
        </div>
      </div>

      {error ? <Notice tone="error">{error}</Notice> : null}

      {importOpen ? (
        <form className="cete_cfg_card cete_center_editor" onSubmit={handleImport}>
          <div className="cete_cfg_head">
            <strong>{t("Import SKILL.md")}</strong>
            <button type="button" className="cete_icon_btn" onClick={() => setImportOpen(false)} title={t("Cancel")}>
              <Icon name="close" size={15} />
            </button>
          </div>
          <label className="cete_field">
            {t("Choose a local .md file or paste its contents")}
            <input
              type="file"
              accept=".md,.markdown,.txt"
              onChange={e => {
                const file = e.target.files?.[0]
                if (!file) return
                void file.text().then(text => setImportText(text))
              }}
            />
          </label>
          <textarea
            className="cete_textarea"
            rows={7}
            required
            placeholder={t("---\nname: Competitor Analysis\ndescription: Compare product features and market positioning\ntriggers:\n  - competitor\n---\n\n## Steps\n1. Clarify the analysis goal\n2. Build a comparison table")}
            value={importText}
            onChange={e => setImportText(e.target.value)}
          />
          <label className="cete_member_row">
            <input type="checkbox" checked={importOverwrite} onChange={e => setImportOverwrite(e.target.checked)} />
            {t("Update an existing skill with this name and keep its version history")}
          </label>
          <div className="cete_workspace_actions">
            <button type="submit" className="cete_btn cete_btn_primary" disabled={saving || !importText.trim()}>
              {saving ? t("Importing...") : t("confirm::Import")}
            </button>
            <button type="button" className="cete_btn" onClick={() => setImportOpen(false)}>{t("Cancel")}</button>
          </div>
        </form>
      ) : null}

      {editing ? (
        <form className="cete_cfg_card cete_center_editor" onSubmit={handleSave}>
          <div className="cete_cfg_head">
            <strong>{editing.id ? t("Edit skill") : t("Create skill")}</strong>
            <button type="button" className="cete_icon_btn" onClick={() => setEditing(null)} title={t("Cancel")}>
              <Icon name="close" size={15} />
            </button>
          </div>
          <div className="cete_field_grid">
            <label className="cete_field">
              {t("Skill name")}
              <input
                className="cete_input"
                required
                maxLength={80}
                placeholder={t("For example: competitor analysis")}
                value={editing.name}
                onChange={e => setEditing({ ...editing, name: e.target.value })}
              />
            </label>
            <label className="cete_field">
              {t("form::When to use this skill")}
              <input
                className="cete_input"
                maxLength={200}
                placeholder={t("For example: research the product, compare competitors, and analyze positioning")}
                value={editing.description ?? ''}
                onChange={e => setEditing({ ...editing, description: e.target.value })}
              />
            </label>
          </div>
          <div className="cete_field_grid">
            <div className="cete_field">
              <span className="cete_label">{t("Trigger keywords (for auto-matching)")}</span>
              <TagChipsInput
                ariaLabel={t("Trigger keywords")}
                placeholder={t("e.g. competitive analysis, research (Enter to add)")}
                values={editing.triggers ?? []}
                onChange={triggers => setEditing({ ...editing, triggers })}
              />
            </div>
            <div className="cete_field">
              <span className="cete_label">{t("Tags")}</span>
              <TagChipsInput
                ariaLabel={t("Tags")}
                placeholder={t("e.g. product, research (Enter to add)")}
                values={editing.tags ?? []}
                onChange={tags => setEditing({ ...editing, tags })}
              />
            </div>
          </div>
          <label className="cete_field">
            {t("Instructions (Markdown)")}
            <textarea
              className="cete_textarea"
              required
              rows={6}
              maxLength={24000}
              placeholder={t("1. Confirm the analysis goal\n2. Collect official sources\n3. Build a core feature comparison\n4. Recommend priorities")}
              value={editing.instructions}
              onChange={e => setEditing({ ...editing, instructions: e.target.value })}
            />
          </label>
          <div className="cete_field_grid">
            <label className="cete_field">
              {t("Output format (optional)")}
              <textarea
                className="cete_textarea"
                rows={3}
                placeholder={t("For example: key findings → feature comparison → gap analysis → next steps")}
                value={editing.outputFormat ?? ''}
                onChange={e => setEditing({ ...editing, outputFormat: e.target.value })}
              />
            </label>
            <label className="cete_field">
              {t("Checks (optional, one per line)")}
              <textarea
                className="cete_textarea"
                rows={3}
                placeholder={t("Include a source for important facts\nSeparate facts from guesses\nDo not invent data")}
                value={validationText}
                onChange={e => setValidationText(e.target.value)}
              />
            </label>
          </div>
          <div className="cete_workspace_actions">
            <button type="submit" className="cete_btn cete_btn_primary" disabled={saving || !editing.name.trim() || !editing.instructions.trim()}>
              {saving ? t("Saving...") : t("Save skill")}
            </button>
            <button type="button" className="cete_btn" onClick={() => setEditing(null)}>{t("Cancel")}</button>
          </div>
        </form>
      ) : null}

      <div className="cete_skill_grid">
        {!editing && !importOpen && !showTemplates && filtered.length === 0 ? (
          <div className="cete_cfg_card" style={{ gridColumn: '1 / -1' }}>
            <p className="cete_hint">
              {query.trim() ? t("No matching skills.") : t("No skills in this category yet.")}
            </p>
          </div>
        ) : null}
        {filtered.map(skill => {
          const boundBots = botsBySkill.get(skill.id) ?? []
          const usedBy = boundBots.length
          return (
            <div className="cete_cfg_card cete_skill_card" key={skill.id}>
              <div className="cete_cfg_head">
                <strong>{skill.name}</strong>
                <span className="cete_chip" data-tone={skill.source === 'learned' ? 'warn' : skill.source === 'imported' ? 'ok' : skill.source === 'builtin' ? 'info' : undefined}>
                  {SOURCE_LABELS[skill.source ?? 'manual']}
                </span>
              </div>
              {skill.description ? <p className="cete_hint" style={{ margin: '4px 0 8px' }}>{skill.description}</p> : null}
              <div className="cete_memory_badges" style={{ marginBottom: 8 }}>
                {boundBots.length > 0 ? (
                  <span className="cete_skill_bind_avatars" title={boundBots.map(b => b.name).join(' · ')}>
                    <span className="cete_av_stack">
                      {boundBots.slice(0, 5).map(b => (
                        <span key={b.id} title={b.name}>{avatarFor(b, 20)}</span>
                      ))}
                    </span>
                    <span className="cete_skill_bind_count">{t("{count} equipped", { count: usedBy })}</span>
                  </span>
                ) : (
                  <span className="cete_chip">{t("No agents bound")}</span>
                )}
                {skill.version && skill.version > 1 ? <span className="cete_chip">v{skill.version}</span> : null}
                {(skill.tags ?? []).map(tag => <span className="cete_chip" key={tag}>#{tag}</span>)}
              </div>
              <div className="cete_workspace_actions">
                <button type="button" className="cete_btn" onClick={() => {
                  setValidationText((skill.validation ?? []).join('\n'))
                  setEditing({
                    id: skill.id,
                    name: skill.name,
                    description: skill.description,
                    instructions: skill.instructions,
                    triggers: skill.triggers ?? [],
                    tags: skill.tags ?? [],
                    outputFormat: skill.outputFormat ?? '',
                    validation: skill.validation ?? [],
                    requiredTools: skill.requiredTools ?? [],
                    source: skill.source ?? 'manual',
                  })
                }}>
                  {t("Edit")}
                </button>
                <button type="button" className="cete_btn" onClick={() => void handleExport(skill)}>
                  {t("Export")}
                </button>
                <button type="button" className="cete_btn" onClick={() => setRemoveTarget(skill)}>
                  {t("Delete")}
                </button>
              </div>
              {skill.history && skill.history.length > 0 ? (
                <details style={{ marginTop: 8 }}>
                  <summary className="cete_hint" style={{ cursor: 'pointer' }}>
                    {t("Version history (current v{version}, previous versions: {count})", { version: skill.version ?? 1, count: skill.history.length })}
                  </summary>
                  <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {skill.history.map(snap => (
                      <div key={snap.version} className="cete_trace_item" style={{ justifyContent: 'space-between' }}>
                        <span className="cete_hint">v{snap.version} · {new Date(snap.savedAtMs).toLocaleString(getLocale())}</span>
                        <button
                          type="button"
                          className="cete_text_action"
                          disabled={saving}
                          onClick={() => void handleRollback(skill, snap.version)}
                        >
                          {t("Restore this version")}
                        </button>
                      </div>
                    ))}
                  </div>
                </details>
              ) : null}
            </div>
          )
        })}
      </div>

      {showTemplates && <details className="cete_templates" open={filter === 'builtin' || skills.length === 0 || !!query.trim()}>
        <summary><Icon name="chevronRight" size={14} />{t("Built-in skill templates")}</summary>
        <div className="cete_skill_grid">
          {templates.map(({ installed, ...tpl }) => {
            return (
              <div className="cete_skill_card" key={tpl.id}>
                <div className="cete_cfg_head">
                  <strong>{tpl.name}<small>{tpl.category}</small></strong>
                  <button type="button" className="cete_icon_btn" disabled={saving || installed}
                    title={installed ? t("Added") : t("Add to library")} aria-label={installed ? t("Added") : t("Add to library")}
                    onClick={() => void installTemplate(tpl)}>
                    <Icon name={installed ? 'check' : 'plus'} size={16} />
                  </button>
                </div>
                <p className="cete_skill_card_desc">{tpl.description}</p>
              </div>
            )
          })}
        </div>
      </details>}

      {removeTarget ? (
        <ConfirmDialog
          title={t("Delete skill")}
          message={t("Delete skill “{name}”? Any agents bound to it will be unbound automatically.", { name: removeTarget.name })}
          confirmLabel={t("confirm::Delete")}
          busy={saving}
          onConfirm={() => void handleDelete(removeTarget)}
          onCancel={() => setRemoveTarget(null)}
        />
      ) : null}
    </div>
  )
}
