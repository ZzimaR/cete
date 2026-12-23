import { t } from '../i18n.ts'
import React, { useState } from 'react'
import type { MemoryScope, MemoryType, PublicBotRecord } from '../../shared/types.ts'
import { ceteApi } from '../api.ts'
import { Icon } from '../icons.tsx'
import { CeteSelect, TagChipsInput } from '../ui.tsx'
import { avatarFor } from '../workbench/display.tsx'

export interface SaveMemoryModalProps {
  initialContent: string
  conversation: PublicBotRecord
  sourceMessageId?: string
  bots: PublicBotRecord[]
  onClose: () => void
  onSaved: () => void
}

export function SaveMemoryModal({ initialContent, conversation, sourceMessageId, bots, onClose, onSaved }: SaveMemoryModalProps) {
  const defaultScope: MemoryScope = conversation.kind === 'room' ? 'room' : 'bot'
  const [scope, setScope] = useState<MemoryScope>(defaultScope)
  const [scopeId, setScopeId] = useState<string>(conversation.id)
  const [type, setType] = useState<MemoryType>(defaultScope === 'room' ? 'decision' : 'preference')
  const [content, setContent] = useState(initialContent.slice(0, 2000))
  const [rationale, setRationale] = useState('')
  const [revisit, setRevisit] = useState('')
  const roomDecision = scope === 'room' && type === 'decision'
  const savedText = roomDecision ? [
    content.trim(),
    rationale.trim() && t("决定依据：{text}", { text: rationale.trim() }),
    revisit.trim() && t("重新评估条件：{text}", { text: revisit.trim() }),
  ].filter(Boolean).join('\n') : content.trim()
  const [pinned, setPinned] = useState(false)
  const [importance, setImportance] = useState(3)
  const [tags, setTags] = useState<string[]>([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const soloBots = bots.filter(b => b.kind === 'bot')
  const rooms = bots.filter(b => b.kind === 'room')

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!content.trim() || savedText.length > 4000) return
    setSaving(true)
    setError('')
    try {
      await ceteApi.saveMemory({
        scope,
        ...(scope !== 'user' ? { scopeId } : {}),
        type,
        content: savedText,
        tags,
        importance,
        pinned,
        sourceMessageId,
        sourceConversationId: conversation.id,
      })
      onSaved()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="cete_backdrop" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <section className="cete_modal cete_workspace_modal" role="dialog" aria-modal="true" aria-label={t("保存为记忆")}>
        <div className="cete_modal_head">
          <div className="cete_modal_title">{t("保存为记忆")}</div>
          <button type="button" className="cete_icon_btn" onClick={onClose} title={t("关闭")}><Icon name="close" size={16} /></button>
        </div>
        <form className="cete_modal_body" onSubmit={handleSubmit}>
          <div className="cete_field_grid">
            <div className="cete_field">
              <span className="cete_label">{t("保存到")}</span>
              <CeteSelect
                ariaLabel={t("记忆作用域")}
                value={scope}
                onChange={v => {
                  const next = v as MemoryScope
                  setScope(next)
                  if (next === 'bot') setScopeId(conversation.kind === 'bot' ? conversation.id : (soloBots[0]?.id ?? ''))
                  else if (next === 'room') setScopeId(conversation.kind === 'room' ? conversation.id : (rooms[0]?.id ?? ''))
                  else setScopeId('')
                }}
                options={[
                  { value: 'user', label: t("全局偏好（所有智能体）") },
                  { value: 'bot', label: t("角色记忆（单个智能体）") },
                  ...(rooms.length > 0 ? [{ value: 'room', label: t("群聊记忆（单个群聊）") }] : []),
                ]}
              />
            </div>
            {scope !== 'user' ? (
              <div className="cete_field">
                <span className="cete_label">{scope === 'bot' ? t("目标智能体") : t("目标群聊")}</span>
                <CeteSelect
                  ariaLabel={t("目标")}
                  value={scopeId}
                  onChange={setScopeId}
                  options={(scope === 'bot' ? soloBots : rooms).map(b => ({
                    value: b.id,
                    label: b.name,
                    sub: b.description || undefined,
                    leading: avatarFor(b, 20),
                  }))}
                />
              </div>
            ) : null}
            <div className="cete_field">
              <span className="cete_label">{t("类型")}</span>
              <CeteSelect
                ariaLabel={t("记忆类型")}
                value={type}
                onChange={v => setType(v as MemoryType)}
                options={[
                  { value: 'preference', label: t("偏好") },
                  { value: 'fact', label: t("事实") },
                  { value: 'decision', label: t("决策") },
                  { value: 'constraint', label: t("约束") },
                  { value: 'summary', label: t("摘要") },
                ]}
              />
            </div>
            <div className="cete_field">
              <span className="cete_label">{t("重要度")}</span>
              <CeteSelect
                ariaLabel={t("重要度")}
                value={String(importance)}
                onChange={v => setImportance(Number(v))}
                options={[
                  { value: '5', label: t("5 · 核心") },
                  { value: '4', label: t("4 · 重要") },
                  { value: '3', label: t("3 · 普通") },
                  { value: '2', label: t("2 · 较低") },
                  { value: '1', label: t("1 · 参考") },
                ]}
              />
            </div>
          </div>
          <label className="cete_field">
            {t("记忆内容（建议精简为一条清晰陈述）")}
            <textarea
              className="cete_textarea"
              required
              rows={4}
              maxLength={4000}
              value={content}
              onChange={e => setContent(e.target.value)}
            />
          </label>
          {roomDecision && <details className="cete_field">
            <summary>{t("补充决定依据和重新评估条件（可选）")}</summary>
            <label>{t("为什么这样决定？")}
              <textarea className="cete_textarea" rows={2} maxLength={800} value={rationale}
                onChange={e => setRationale(e.target.value)} />
            </label>
            <label>{t("什么时候值得重新考虑？")}
              <textarea className="cete_textarea" rows={2} maxLength={800} value={revisit}
                onChange={e => setRevisit(e.target.value)} />
            </label>
            <div className="cete_hint">{t("随决定一起保存到目标群，群成员可见。")}</div>
          </details>}
          {savedText.length > 4000 && <div role="alert" className="cete_modal_error">{t("请将决定和补充内容缩短到 4000 字以内。")}</div>}
          <div className="cete_field">
            <span className="cete_label">{t("标签（可选）")}</span>
            <TagChipsInput
              ariaLabel={t("标签")}
              values={tags}
              onChange={setTags}
              placeholder={t("例如：偏好、规范（回车添加）")}
            />
          </div>
          <label className="cete_member_row">
            <input type="checkbox" checked={pinned} onChange={e => setPinned(e.target.checked)} />
            {t("置顶此记忆（每次对话优先加载）")}
          </label>
          {error ? <div role="alert" className="cete_modal_error">{error}</div> : null}
          <div className="cete_workspace_actions">
            <button type="submit" className="cete_btn cete_btn_primary" disabled={saving || !content.trim() || savedText.length > 4000 || (scope !== 'user' && !scopeId)}>
              {saving ? t("保存中...") : t("保存记忆")}
            </button>
            <button type="button" className="cete_btn" onClick={onClose}>{t("取消")}</button>
          </div>
        </form>
      </section>
    </div>
  )
}
