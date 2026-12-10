import React, { useState } from 'react'
import type { MemoryRecord, MemoryScope, PublicBotRecord } from '../../shared/types.ts'
import { ceteApi } from '../api.ts'
import { Icon } from '../icons.tsx'

export interface MemorySuggestionListProps {
  suggestions: MemoryRecord[]
  bots: PublicBotRecord[]
  onResolved: () => void
}

const SCOPE_LABELS: Record<MemoryScope, string> = {
  user: '全局偏好',
  bot: '角色记忆',
  room: '群聊记忆',
}

function SuggestionCard({ item, bots, onResolved }: {
  item: MemoryRecord
  bots: PublicBotRecord[]
  onResolved: () => void
}) {
  const [editing, setEditing] = useState(false)
  const [content, setContent] = useState(item.content)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const action = item.suggestedAction ?? 'add'
  const targetName = item.scope === 'user'
    ? '全部智能体'
    : (bots.find(b => b.id === item.scopeId)?.name ?? SCOPE_LABELS[item.scope])

  const title = action === 'update' || action === 'merge'
    ? '发现已有记忆需要更新'
    : action === 'archive'
      ? '建议归档过时记忆'
      : '发现一条值得记住的信息'

  const approveLabel = action === 'update' || action === 'merge'
    ? '确认更新'
    : action === 'archive'
      ? '确认归档'
      : '记住'

  const handleConfirm = async (decision: 'approve' | 'dismiss') => {
    setBusy(true)
    setError('')
    try {
      const res = await ceteApi.confirmMemory({
        id: item.id,
        action: decision,
        ...(decision === 'approve' && editing ? { content: content.trim() } : {}),
      })
      if (res.stale) {
        setError(res.reason || '这条记忆在建议生成后已被修改或归档，请检查最新内容或忽略此建议。')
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
          <Icon name="brain" size={14} />
          <strong>{title}</strong>
          <span className="cete_chip">{SCOPE_LABELS[item.scope]} · {targetName}</span>
        </span>
      </div>

      {item.suggestedPinned !== undefined ? <div className="cete_hint">确认后将{item.suggestedPinned ? '置顶' : '取消置顶'}此记忆</div> : null}
      {item.previousContent ? (
        <div className="cete_mem_suggest_diff">
          <div className="cete_mem_diff_old">原有：{item.previousContent}</div>
          {action !== 'archive' ? <div className="cete_mem_diff_new">更新：{content}</div> : null}
        </div>
      ) : null}

      {editing ? (
        <textarea
          className="cete_textarea"
          rows={2}
          value={content}
          onChange={e => setContent(e.target.value)}
        />
      ) : !item.previousContent ? (
        <div className="cete_mem_suggest_body">{item.content}</div>
      ) : null}

      {error ? <div className="cete_modal_error">{error}</div> : null}

      <div className="cete_mem_suggest_acts">
        <button type="button" className="cete_btn" disabled={busy} onClick={() => void handleConfirm('dismiss')}>
          忽略
        </button>
        {action !== 'archive' ? (
          <button type="button" className="cete_btn" disabled={busy} onClick={() => setEditing(v => !v)}>
            {editing ? '完成编辑' : '编辑'}
          </button>
        ) : null}
        <button
          type="button"
          className="cete_btn cete_btn_primary"
          disabled={busy || (action !== 'archive' && !content.trim())}
          onClick={() => void handleConfirm('approve')}
        >
          {busy ? '处理中...' : approveLabel}
        </button>
      </div>
    </div>
  )
}

export function MemorySuggestionList({ suggestions, bots, onResolved }: MemorySuggestionListProps) {
  if (suggestions.length === 0) return null
  return (
    <div className="cete_mem_suggest_list" aria-label="记忆建议">
      {suggestions.slice(0, 3).map(item => (
        <SuggestionCard key={item.id} item={item} bots={bots} onResolved={onResolved} />
      ))}
    </div>
  )
}
