import React, { useState } from 'react'
import type { MemoryScope, MemoryType, PublicBotRecord } from '../../shared/types.ts'
import { ceteApi } from '../api.ts'
import { Icon } from '../icons.tsx'
import { CeteSelect } from '../ui.tsx'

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
  const [pinned, setPinned] = useState(false)
  const [importance, setImportance] = useState(3)
  const [tagsText, setTagsText] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const soloBots = bots.filter(b => b.kind === 'bot')
  const rooms = bots.filter(b => b.kind === 'room')

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!content.trim()) return
    setSaving(true)
    setError('')
    try {
      await ceteApi.saveMemory({
        scope,
        ...(scope !== 'user' ? { scopeId } : {}),
        type,
        content: content.trim(),
        tags: tagsText.split(/[,，]/).map(s => s.trim()).filter(Boolean),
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
      <section className="cete_modal cete_workspace_modal" role="dialog" aria-modal="true" aria-label="保存为记忆">
        <div className="cete_modal_head">
          <div className="cete_modal_title">保存为记忆</div>
          <button type="button" className="cete_icon_btn" onClick={onClose} title="关闭"><Icon name="close" size={16} /></button>
        </div>
        <form className="cete_modal_body" onSubmit={handleSubmit}>
          <div className="cete_field_grid">
            <div className="cete_field">
              <span className="cete_label">保存到</span>
              <CeteSelect
                ariaLabel="记忆作用域"
                value={scope}
                onChange={v => {
                  const next = v as MemoryScope
                  setScope(next)
                  if (next === 'bot') setScopeId(conversation.kind === 'bot' ? conversation.id : (soloBots[0]?.id ?? ''))
                  else if (next === 'room') setScopeId(conversation.kind === 'room' ? conversation.id : (rooms[0]?.id ?? ''))
                  else setScopeId('')
                }}
                options={[
                  { value: 'user', label: '全局偏好（所有智能体）' },
                  { value: 'bot', label: '角色记忆（单个智能体）' },
                  ...(rooms.length > 0 ? [{ value: 'room', label: '项目记忆（单个项目频道）' }] : []),
                ]}
              />
            </div>
            {scope !== 'user' ? (
              <div className="cete_field">
                <span className="cete_label">{scope === 'bot' ? '目标智能体' : '目标项目频道'}</span>
                <CeteSelect
                  ariaLabel="目标"
                  value={scopeId}
                  onChange={setScopeId}
                  options={(scope === 'bot' ? soloBots : rooms).map(b => ({ value: b.id, label: b.name }))}
                />
              </div>
            ) : null}
            <div className="cete_field">
              <span className="cete_label">类型</span>
              <CeteSelect
                ariaLabel="记忆类型"
                value={type}
                onChange={v => setType(v as MemoryType)}
                options={[
                  { value: 'preference', label: '偏好' },
                  { value: 'fact', label: '事实' },
                  { value: 'decision', label: '决策' },
                  { value: 'constraint', label: '约束' },
                  { value: 'summary', label: '摘要' },
                ]}
              />
            </div>
            <div className="cete_field">
              <span className="cete_label">重要度</span>
              <CeteSelect
                ariaLabel="重要度"
                value={String(importance)}
                onChange={v => setImportance(Number(v))}
                options={[
                  { value: '5', label: '5 · 核心' },
                  { value: '4', label: '4 · 重要' },
                  { value: '3', label: '3 · 普通' },
                  { value: '2', label: '2 · 较低' },
                  { value: '1', label: '1 · 参考' },
                ]}
              />
            </div>
          </div>
          <label className="cete_field">
            记忆内容（建议精简为一条清晰陈述）
            <textarea
              className="cete_textarea"
              required
              rows={4}
              maxLength={4000}
              value={content}
              onChange={e => setContent(e.target.value)}
            />
          </label>
          <label className="cete_field">
            标签（逗号分隔，可选）
            <input className="cete_input" value={tagsText} onChange={e => setTagsText(e.target.value)} placeholder="例如：偏好, 规范" />
          </label>
          <label className="cete_member_row">
            <input type="checkbox" checked={pinned} onChange={e => setPinned(e.target.checked)} />
            置顶此记忆（每次对话优先加载）
          </label>
          {error ? <div role="alert" className="cete_modal_error">{error}</div> : null}
          <div className="cete_workspace_actions">
            <button type="submit" className="cete_btn cete_btn_primary" disabled={saving || !content.trim() || (scope !== 'user' && !scopeId)}>
              {saving ? '保存中...' : '保存记忆'}
            </button>
            <button type="button" className="cete_btn" onClick={onClose}>取消</button>
          </div>
        </form>
      </section>
    </div>
  )
}
