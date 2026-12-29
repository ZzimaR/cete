import { Notice } from '../../components/ui/Notice.tsx'
import { Tabs } from '../../components/ui/Tabs.tsx'
import { PageHeader } from '../../components/ui/PageFrame.tsx'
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
  builtin: t("内置模板"),
  manual: t("手动创建"),
  learned: t("对话沉淀"),
  imported: t("导入"),
})

/** A page of its own, or one tab of the plugin page when `embedded`. */
export function SkillCenter({ skills, bots, onChanged, embedded }: SkillCenterProps & { embedded?: boolean }) {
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
      {t("导入 SKILL.md")}
    </button>
    <button type="button" className="cete_btn cete_btn_primary" onClick={() => { setImportOpen(false); openNew() }}>
      <Icon name="plus" size={14} /> {t("创建技能")}
    </button>
  </>
  const body = (
    <div className="cete_center_view" data-embedded={embedded}>
      <div className="cete_center_intro">
        <p className="cete_hint">{t("沉淀可复用的工作方法。技能支持「始终启用 / 智能匹配 / 手动调用」，也可以在输入框输入 / 直接调用。")}</p>
        {embedded && actions}
      </div>
      <div className="cete_center_toolbar">
        <Tabs label={t("技能来源筛选")} value={filter} onChange={setFilter} items={[
          { id: 'all', label: `${t("全部")} (${skills.length})` }, { id: 'manual', label: t("手动创建") },
          { id: 'learned', label: t("对话沉淀") }, { id: 'builtin', label: t("内置模板") },
        ]} />
        <div className="cete_center_filters">
          <input
            className="cete_input"
            type="search"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder={t("搜索技能名称、触发词或标签...")}
            aria-label={t("搜索技能")}
          />
        </div>
      </div>

      {error ? <Notice tone="error">{error}</Notice> : null}

      {importOpen ? (
        <form className="cete_cfg_card cete_center_editor" onSubmit={handleImport}>
          <div className="cete_cfg_head">
            <strong>{t("导入 SKILL.md")}</strong>
            <button type="button" className="cete_icon_btn" onClick={() => setImportOpen(false)} title={t("取消")}>
              <Icon name="close" size={15} />
            </button>
          </div>
          <label className="cete_field">
            {t("选择本地 .md 文件或直接粘贴内容")}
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
            placeholder={'---\nname: 竞品分析\ndescription: 对比产品功能与市场定位\ntriggers:\n  - 竞品\n---\n\n## 执行步骤\n1. 确认分析目标\n2. 制作对比表'}
            value={importText}
            onChange={e => setImportText(e.target.value)}
          />
          <label className="cete_member_row">
            <input type="checkbox" checked={importOverwrite} onChange={e => setImportOverwrite(e.target.checked)} />
            {t("若存在同名技能，直接更新为新版本（保留旧版本历史）")}
          </label>
          <div className="cete_workspace_actions">
            <button type="submit" className="cete_btn cete_btn_primary" disabled={saving || !importText.trim()}>
              {saving ? t("导入中...") : t("确认导入")}
            </button>
            <button type="button" className="cete_btn" onClick={() => setImportOpen(false)}>{t("取消")}</button>
          </div>
        </form>
      ) : null}

      {editing ? (
        <form className="cete_cfg_card cete_center_editor" onSubmit={handleSave}>
          <div className="cete_cfg_head">
            <strong>{editing.id ? t("编辑技能") : t("创建技能")}</strong>
            <button type="button" className="cete_icon_btn" onClick={() => setEditing(null)} title={t("取消")}>
              <Icon name="close" size={15} />
            </button>
          </div>
          <div className="cete_field_grid">
            <label className="cete_field">
              {t("技能名称")}
              <input
                className="cete_input"
                required
                maxLength={80}
                placeholder={t("例如：竞品分析")}
                value={editing.name}
                onChange={e => setEditing({ ...editing, name: e.target.value })}
              />
            </label>
            <label className="cete_field">
              {t("适用场景（简短描述）")}
              <input
                className="cete_input"
                maxLength={200}
                placeholder={t("例如：进行产品调研、竞品对比与市场定位分析")}
                value={editing.description ?? ''}
                onChange={e => setEditing({ ...editing, description: e.target.value })}
              />
            </label>
          </div>
          <div className="cete_field_grid">
            <div className="cete_field">
              <span className="cete_label">{t("触发关键词（用于智能匹配）")}</span>
              <TagChipsInput
                ariaLabel={t("触发关键词")}
                placeholder={t("例如：竞品分析、市场调研（回车添加）")}
                values={editing.triggers ?? []}
                onChange={triggers => setEditing({ ...editing, triggers })}
              />
            </div>
            <div className="cete_field">
              <span className="cete_label">{t("标签")}</span>
              <TagChipsInput
                ariaLabel={t("标签")}
                placeholder={t("例如：产品、调研（回车添加）")}
                values={editing.tags ?? []}
                onChange={tags => setEditing({ ...editing, tags })}
              />
            </div>
          </div>
          <label className="cete_field">
            {t("执行步骤与指令（Markdown）")}
            <textarea
              className="cete_textarea"
              required
              rows={6}
              maxLength={24000}
              placeholder={t("1. 确认分析目标\n2. 收集官方资料\n3. 制作核心功能对比表\n4. 给出优先级建议")}
              value={editing.instructions}
              onChange={e => setEditing({ ...editing, instructions: e.target.value })}
            />
          </label>
          <div className="cete_field_grid">
            <label className="cete_field">
              {t("输出格式（可选）")}
              <textarea
                className="cete_textarea"
                rows={3}
                placeholder={t("例如：核心结论 → 功能对比表 → 差异分析 → 下一步建议")}
                value={editing.outputFormat ?? ''}
                onChange={e => setEditing({ ...editing, outputFormat: e.target.value })}
              />
            </label>
            <label className="cete_field">
              {t("验证要求（每行一条，可选）")}
              <textarea
                className="cete_textarea"
                rows={3}
                placeholder={t("重要事实包含来源\n区分事实和推测\n不编造数据")}
                value={validationText}
                onChange={e => setValidationText(e.target.value)}
              />
            </label>
          </div>
          <div className="cete_workspace_actions">
            <button type="submit" className="cete_btn cete_btn_primary" disabled={saving || !editing.name.trim() || !editing.instructions.trim()}>
              {saving ? t("保存中...") : t("保存技能")}
            </button>
            <button type="button" className="cete_btn" onClick={() => setEditing(null)}>{t("取消")}</button>
          </div>
        </form>
      ) : null}

      <div className="cete_skill_grid">
        {!editing && !importOpen && !showTemplates && filtered.length === 0 ? (
          <div className="cete_cfg_card" style={{ gridColumn: '1 / -1' }}>
            <p className="cete_hint">
              {query.trim() ? t("没有匹配的技能。") : t("这个分类下还没有技能。")}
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
                <span className="cete_chip">{SOURCE_LABELS[skill.source ?? 'manual']}</span>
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
                    <span className="cete_skill_bind_count">{t("{count} 位装备", { count: usedBy })}</span>
                  </span>
                ) : (
                  <span className="cete_chip">{t("暂未绑定智能体")}</span>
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
                  {t("编辑")}
                </button>
                <button type="button" className="cete_btn" onClick={() => void handleExport(skill)}>
                  {t("导出")}
                </button>
                <button type="button" className="cete_btn" onClick={() => setRemoveTarget(skill)}>
                  {t("删除")}
                </button>
              </div>
              {skill.history && skill.history.length > 0 ? (
                <details style={{ marginTop: 8 }}>
                  <summary className="cete_hint" style={{ cursor: 'pointer' }}>
                    {t("版本历史（当前 v{version}，共 {count} 个历史版本）", { version: skill.version ?? 1, count: skill.history.length })}
                  </summary>
                  <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {skill.history.map(snap => (
                      <div key={snap.version} className="cete_trace_item" style={{ justifyContent: 'space-between' }}>
                        <span className="cete_hint">v{snap.version} · {new Date(snap.savedAtMs).toLocaleString(getLocale())}</span>
                        <button
                          type="button"
                          className="cete_link_btn"
                          disabled={saving}
                          onClick={() => void handleRollback(skill, snap.version)}
                        >
                          {t("恢复此版本")}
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
        <summary><Icon name="chevronRight" size={14} />{t("内置技能模板")}</summary>
        <div className="cete_skill_grid">
          {templates.map(({ installed, ...tpl }) => {
            return (
              <div className="cete_skill_card" key={tpl.id}>
                <div className="cete_cfg_head">
                  <strong>{tpl.name}<small>{tpl.category}</small></strong>
                  <button type="button" className="cete_icon_btn" disabled={saving || installed}
                    title={installed ? t("已添加") : t("添加到技能库")} aria-label={installed ? t("已添加") : t("添加到技能库")}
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
          title={t("删除技能")}
          message={`确定删除技能「${removeTarget.name}」？已绑定该技能的智能体会自动解除绑定。`}
          confirmLabel={t("确认删除")}
          busy={saving}
          onConfirm={() => void handleDelete(removeTarget)}
          onCancel={() => setRemoveTarget(null)}
        />
      ) : null}
    </div>
  )
  return embedded ? body : <section className="cete_page" aria-label={t("技能")}>
    <PageHeader icon="layers" title={t("技能")}>{actions}</PageHeader>
    {body}
  </section>
}
