import { Notice } from '../../components/ui/Notice.tsx'
import { formatRule, readRule } from '@cete/contracts/lesson-rules.ts'
import { RuleEditor, ruleError, RuleText } from './LessonRule.tsx'
import { MemoryDiff } from './MemoryDetails.tsx'
import { displayBotName, localize, t } from '../../i18n/index.ts'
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
  user: '全局偏好',
  bot: '智能体记忆',
  room: '群聊记忆',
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
    ? t("全部智能体")
    : owner ? displayBotName(owner.id, owner.name) : SCOPE_LABELS[item.scope]

  const title = action === 'update' || action === 'merge'
    ? t("发现已有记忆需要更新")
    : action === 'archive'
      ? t("建议归档过时记忆")
      : alternatives ? t("发现相似记忆") : t("发现一条值得记住的信息")

  const approveLabel = action === 'update' || action === 'merge'
    ? t("确认更新")
    : action === 'archive'
      ? t("确认归档")
      : alternatives ? t("两条都留") : item.lessonKind ? t("记住") : t("确认新增")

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
        setError(res.reason || t("这条记忆在建议生成后已被修改或归档，请检查最新内容或忽略此建议。"))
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
            ? item.dmOnly ? t("仅单聊") : t("单聊与群聊")
            : SCOPE_LABELS[item.scope]} · {targetName}{project && ' · ' + project}</span>
          </>}
        </span>
      </div>

      {item.lessonKind && <div className="cete_hint">{t("反馈已保留，确认后才会作为长期经验使用。")}</div>}
      {item.suggestedPinned !== undefined ? <div className="cete_hint">{t("确认后将{action}此记忆", { action: item.suggestedPinned ? t("置顶") : t("取消置顶") })}</div> : null}
      {item.previousContent && <MemoryDiff item={item} content={content} />}

      {!alternatives && item.previousContent && (action === 'archive' || item.content !== item.previousContent) ? (
        <div className="cete_hint">{t("待确认期间暂停引用原记录，忽略后恢复。")}</div>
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

      {lostProject ? <div className="cete_hint">{t("原来只用在一个项目里，那个项目不在这里。确认后会用在所有项目里。")}</div>
        : project && action === 'add' && <label className="cete_member_row">
        <input type="checkbox" checked={onlyHere} disabled={busy} onChange={e => setOnlyHere(e.target.checked)} />
        {t("只在项目「{name}」里使用", { name: project })}
      </label>}

      {error ? <Notice tone="error">{error}</Notice> : null}

      <div className="cete_mem_suggest_acts">
        {alternatives && <button type="button" className="cete_btn" disabled={busy || invalid}
          onClick={() => void handleConfirm('replace')}>{t("替换原记录")}</button>}
        <button type="button" className="cete_btn" disabled={busy} onClick={() => void handleConfirm('dismiss')}>
          {t("忽略")}
        </button>
        {action !== 'archive' ? (
          <button type="button" className="cete_btn" disabled={busy || (editing && invalid)} onClick={() => setEditing(v => !v)}>
            {editing ? t("完成编辑") : t("编辑")}
          </button>
        ) : null}
        <button
          type="button"
          className={alternatives ? 'cete_btn' : 'cete_btn cete_btn_primary'}
          disabled={busy || (action !== 'archive' && invalid)}
          onClick={() => void handleConfirm('approve')}
        >
          {busy ? t("处理中...") : approveLabel}
        </button>
      </div>
    </div>
  )
}

export function MemorySuggestionList({ suggestions, bots, onResolved }: MemorySuggestionListProps) {
  const projects = useProjects()
  if (suggestions.length === 0) return null
  return (
    <div className="cete_mem_suggest_list" aria-label={t("记忆建议")}>
      {suggestions.slice(0, 3).map(item => (
        <SuggestionCard key={item.id} item={item} bots={bots} projects={projects} onResolved={onResolved} />
      ))}
    </div>
  )
}
