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
        setError(t("自动提炼草稿失败（可手动编辑）：{error}", { error: err instanceof Error ? err.message : String(err) }))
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
    <Dialog className="cete_workspace_modal" label={t("从对话创建技能")} busy={saving} onClose={onClose}>
      <form onSubmit={handleSubmit}>
        <DialogHead title={t("从对话创建技能")} busy={saving} onClose={onClose} />
        <div className="cete_modal_body">
          <div className="cete_field">
            <span className="cete_label">{t("提取范围")}</span>
            <Tabs kind="choice" label={t("提取范围")} value={scope} onChange={setScope} disabled={loading}
              items={[{ id: 'turn', label: t("当前任务（推荐）") }, { id: 'recent3', label: t("最近 3 轮对话") }]} />
          </div>
          {loading ? (
            <p className="cete_hint" role="status">{t("已本地脱敏潜在密钥，正在结合选定对话提炼可复用技能草稿…")}</p>
          ) : null}
          {error ? <Notice tone="error">{error}</Notice> : null}
          <fieldset className="cete_extensions" disabled={loading || saving}>
          <div className="cete_field_grid">
            <label className="cete_field">
              {t("技能名称")}
              <input className="cete_input" required maxLength={80} value={name} onChange={e => setName(e.target.value)} placeholder={t("例如：竞品分析报告")} />
            </label>
            <label className="cete_field">
              {t("适用场景")}
              <input className="cete_input" maxLength={200} value={description} onChange={e => setDescription(e.target.value)} placeholder={t("何时使用该技能")} />
            </label>
          </div>
          <div className="cete_field_grid">
            <div className="cete_field">
              <span className="cete_label">{t("触发关键词")}</span>
              <TagChipsInput
                ariaLabel={t("触发关键词")}
                values={triggers}
                onChange={setTriggers}
                placeholder={t("例如：竞品、市场调研（回车添加）")}
              />
            </div>
            <div className="cete_field">
              <span className="cete_label">{t("标签")}</span>
              <TagChipsInput
                ariaLabel={t("标签")}
                values={tags}
                onChange={setTags}
                placeholder={t("例如：产品、分析（回车添加）")}
              />
            </div>
          </div>
          <label className="cete_field">
            {t("执行步骤与方法")}
            <textarea className="cete_textarea" required rows={6} maxLength={24000} value={instructions} onChange={e => setInstructions(e.target.value)} />
          </label>
          <div className="cete_field_grid">
            <label className="cete_field">
              {t("输出格式（可选）")}
              <textarea className="cete_textarea" rows={2} value={outputFormat} onChange={e => setOutputFormat(e.target.value)} />
            </label>
            <label className="cete_field">
              {t("验证要求（每行一条，可选）")}
              <textarea className="cete_textarea" rows={2} value={validationText} onChange={e => setValidationText(e.target.value)} />
            </label>
          </div>
          {conversation.kind === 'bot' ? (
            <label className="cete_member_row">
              <input type="checkbox" checked={bindToCurrentBot} onChange={e => setBindToCurrentBot(e.target.checked)} />
              {t("同时为「{name}」启用（默认智能匹配）", { name: conversation.name })}
            </label>
          ) : null}
          </fieldset>
        </div>
        <div className="cete_modal_foot">
          <button type="button" className="cete_btn cete_btn_subtle" disabled={saving} onClick={onClose}>{t("取消")}</button>
          <button type="submit" className="cete_btn cete_btn_primary" disabled={saving || loading || !name.trim() || !instructions.trim()}>
            {saving ? t("保存中...") : t("保存技能")}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
