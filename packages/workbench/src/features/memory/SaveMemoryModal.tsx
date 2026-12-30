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
  sourceSessionId?: string
  sourceMessageId?: string
  bots: PublicBotRecord[]
  onClose: () => void
  onSaved: (name: string) => void
}

export function SaveMemoryModal({ initialContent, conversation, folder, sourceSessionId, sourceMessageId, bots, onClose, onSaved }: SaveMemoryModalProps) {
  const [scopeId, setScopeId] = useState(conversation.id)
  const [dmOnly, setDmOnly] = useState(true)
  const target = bots.find(b => b.id === scopeId)
  const scope: MemoryScope = target?.kind ?? 'user'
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
    rationale.trim() && t("决定依据：{text}", { text: rationale.trim() }),
    revisit.trim() && t("重新评估条件：{text}", { text: revisit.trim() }),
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
      onSaved(target ? displayBotName(target.id, target.name) : t("全局偏好"))
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog className="cete_save_memory" label={t("保存为记忆")} busy={saving} onClose={onClose}>
      <form onSubmit={handleSubmit}>
        <DialogHead title={<><Icon name="brain" size={18} />{t("保存为记忆")}</>} busy={saving} onClose={onClose} />
        <div className="cete_modal_body" inert={saving || undefined}>
          <div className="cete_field_grid">
            <div className="cete_field">
              <span className="cete_label">{t("保存到")}</span>
              <CeteSelect
                ariaLabel={t("保存到")}
                value={scopeId}
                onChange={id => { if (id !== scopeId) resetAudience(id, true) }}
                options={[
                  ...bots.map(b => ({
                    value: b.id,
                    label: b.kind === 'room' ? t("群聊 · {name}", { name: b.name }) : t("智能体 · {name}", { name: displayBotName(b.id, b.name) }),
                    leading: avatarFor(b, 20),
                  })),
                  { value: '', label: t("全局偏好（所有智能体）") },
                ]}
              />
            </div>
            <div className="cete_field">
              <span className="cete_label">{t("类型")}</span>
              <CeteSelect
                ariaLabel={t("记忆类型")}
                value={type}
                onChange={v => edit({ type: v as MemoryType })}
                options={[
                  { value: 'preference', label: t("偏好") },
                  { value: 'fact', label: t("事实") },
                  { value: 'decision', label: t("决策") },
                  { value: 'constraint', label: t("约束") },
                  { value: 'summary', label: t("摘要") },
                ]}
              />
            </div>
          </div>
          {scope === 'bot' && (
            <label className="cete_member_row">
              <input type="checkbox" checked={dmOnly} onChange={e => resetAudience(scopeId, e.target.checked)} />
              {t("仅用于你和该智能体的单聊")}
            </label>
          )}
          {project && <label className="cete_member_row">
            <input type="checkbox" checked={onlyHere} onChange={e => edit({ onlyHere: e.target.checked })} />
            {t("只在项目「{name}」里使用", { name: projectLabel(projects, project.id) })}
          </label>}
          <div className="cete_audience">{scope === 'bot' && !dmOnly
            ? t("该智能体在群聊或回答其他智能体时也能使用这条记忆。") : audienceText(scope, target, dmOnly)}</div>
          <label className="cete_field">
            <span className="cete_label">{sharing ? t("可共享的结论") : t("记忆内容")}</span>
            {sharing && <span className="cete_hint">{t("只写允许对方使用的内容。原消息不会附带，修改原文也不会同步。")}</span>}
            <textarea className="cete_textarea" rows={4} data-autofocus required value={content}
              placeholder={t("写下希望下次还记得的事")} onChange={e => edit({ content: e.target.value })} />
          </label>
          {roomDecision && <details>
            <summary><Icon name="chevronRight" size={14} />{t("补充理由与重新考虑的条件")}</summary>
            <div className="cete_field_grid">
              <label className="cete_field">{t("为什么这样决定？")}
                <textarea className="cete_textarea" rows={2} value={rationale}
                  placeholder={t("例如，现有测试已经全部通过")} onChange={e => edit({ rationale: e.target.value })} />
              </label>
              <label className="cete_field">{t("什么时候值得重新考虑？")}
                <textarea className="cete_textarea" rows={2} value={revisit}
                  placeholder={t("例如，出现新的失败案例")} onChange={e => edit({ revisit: e.target.value })} />
              </label>
            </div>
            <div className="cete_hint">{t("随决定一起保存到目标群，群成员可见。")}</div>
          </details>}
          <details>
            <summary><Icon name="chevronRight" size={14} />{t("标签与优先级")}</summary>
            <div className="cete_field_grid">
              <div className="cete_field">
                <span className="cete_label">{t("标签（可选）")}</span>
                <TagChipsInput key={key}
                  ariaLabel={t("标签")}
                  values={tags}
                  onChange={tags => edit({ tags })}
                  placeholder={t("例如：偏好、规范（回车添加）")}
                />
              </div>
              <div className="cete_field">
                <span className="cete_label">{t("重要度")}</span>
                <CeteSelect
                  ariaLabel={t("重要度")}
                  value={String(importance)}
                  onChange={v => edit({ importance: Number(v) })}
                  options={[t("1 · 参考"), t("2 · 较低"), t("3 · 普通"), t("4 · 重要"), t("5 · 核心")].map((label, i) => ({
                    value: String(i + 1), label,
                  }))}
                />
              </div>
            </div>
            <label className="cete_member_row">
              <input type="checkbox" checked={pinned} onChange={e => edit({ pinned: e.target.checked })} />
              {t("置顶（每次优先加载）")}
            </label>
          </details>
        </div>
        <div className="cete_modal_foot">
          <div className="cete_modal_foot_start">
            {error || tooLong
              ? <Notice tone="error">{tooLong ? t("记忆内容不能超过 4000 个字符。") : error}</Notice>
              : <span className="cete_hint">{savedText.length} / 4000</span>}
          </div>
          <button type="button" className="cete_btn cete_btn_subtle" disabled={saving} onClick={onClose}>{t("取消")}</button>
          <button type="submit" className="cete_btn cete_btn_primary" disabled={!canSave}>
            {saving ? t("保存中...") : sharing && roomDecision ? t("保存为群决定") : t("保存记忆")}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
