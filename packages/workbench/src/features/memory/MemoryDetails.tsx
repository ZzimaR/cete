import { JudgmentHistory } from './JudgmentFeedback.tsx'
import { defaultUse } from '@cete/contracts/memory-use.ts'
import { MemoryUseHint } from './MemoryUseHint.tsx'
import { RuleText } from './LessonRule.tsx'
import { useEffect, useState } from 'react'
import { ShareDecision } from './ShareDecision.tsx'
import type { MemoryRecord, PublicBotRecord } from '@cete/contracts/types.ts'
import { ceteApi } from '../../api/index.ts'
import { getLocale, t } from '../../i18n/index.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { LessonHistory } from './LessonOrigin.tsx'
import { TYPE_LABELS } from './labels.ts'

function dateLabel(ms: number) {
  return new Date(ms).toLocaleString(getLocale(), {
    year: new Date(ms).getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
    month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
  })
}

export function SupportLabel({ item }: { item: MemoryRecord }) {
  if (!item.supportCount || !item.lastSupportedAtMs) return null
  return <span className="cete_support" title={t("最近佐证于 {date}。仅统计当前版本最近 32 次有具体依据的一次通过。", { date: new Date(item.lastSupportedAtMs).toLocaleString(getLocale()) })}>
    <Icon name="check" size={14} />{t("验收佐证 {count} 次", { count: item.supportCount })}
  </span>
}

export function MemoryDiff({ item, content = item.content }: { item: MemoryRecord; content?: string }) {
  return <div className="cete_mem_suggest_diff">
    <div className="cete_mem_diff_old"><span>{t("原内容")}</span><div>{item.lessonKind ? <RuleText content={item.previousContent ?? ''} /> : item.previousContent}</div></div>
    {item.suggestedAction !== 'archive' && <div className="cete_mem_diff_new"><span>{t("建议内容")}</span><div>{item.lessonKind ? <RuleText content={content} /> : content}</div></div>}
  </div>
}

type Props = { item: MemoryRecord; onEdit: (text: string) => void }

function RevisionHistory({ item, onEdit }: Props) {
  const [versions, setVersions] = useState<Awaited<ReturnType<typeof ceteApi.memoryHistory>>['history'] | null>()
  useEffect(() => {
    let current = true
    setVersions(undefined)
    void ceteApi.memoryHistory(item.id).then(({ history }) => {
      if (current) setVersions(history)
    }).catch(() => { if (current) setVersions(null) })
    return () => { current = false }
  }, [item.id, item.updatedAtMs])
  if (!versions) return <div className="cete_hint" role="status">{versions === null ? t("无法读取修订记录。") : t("加载中…")}</div>
  return <ol className="cete_version_list">
    {versions.map((version, index) => <li className="cete_version_row" key={index}>
      <div className="cete_version_head">
        <time title={new Date(version.replacedAtMs).toLocaleString(getLocale())}>{t("{date} 前的版本", { date: dateLabel(version.replacedAtMs) })}</time>
        {item.status === 'active' && <button type="button" className="cete_memory_link" onClick={() => onEdit(version.content)}>
          <Icon name="history" size={14} />{t("用此版编辑")}
        </button>}
      </div>
      <div>{item.lessonKind ? <RuleText content={version.content} /> : version.content}</div>
    </li>)}
  </ol>
}

export type DetailsPanel = 'details' | 'history' | 'source' | 'publish'

export function MemoryDetails({ item, onEdit, reload, onSource, rooms, panel, setPanel }: Props & {
  reload: () => void
  onSource?: () => void
  rooms: PublicBotRecord[]
  panel: DetailsPanel
  setPanel: (panel?: DetailsPanel) => void
}) {
  const lesson = item.lessonTaskId && item.sourceConversationId && item.scopeId
  const active = item.status === 'active' && (item.expiresAtMs ?? Infinity) > Date.now()
  const toggle = (next: DetailsPanel) => setPanel(panel === next ? 'details' : next)
  const close = <button type="button" className="cete_memory_link cete_memory_close" onClick={() => setPanel()}>{t("收起")}</button>
  if (panel === 'publish') {
    return <div className="cete_memory_panel">
      <ShareDecision key={item.updatedAtMs} item={item} rooms={rooms} changed={() => { setPanel(); reload() }} />
      {close}
    </div>
  }
  return <div className="cete_memory_panel">
    <div className="cete_memory_meta">
      {active && !item.recallPaused && <MemoryUseHint advice={defaultUse(item)} brief />}
      <SupportLabel item={item} />
      {!item.lessonKind && <span>{TYPE_LABELS[item.type]}</span>}
      {!item.lessonKind && <span>{t("重要度 {score}/5", { score: item.importance })}</span>}
      {!item.lessonKind && (item.tags ?? []).map(tag => <span key={tag}>#{tag}</span>)}
      <time title={new Date(item.updatedAtMs).toLocaleString(getLocale())}>{t("更新于 {date}", { date: dateLabel(item.updatedAtMs) })}</time>
      {item.lastUsedAtMs && <time title={new Date(item.lastUsedAtMs).toLocaleString(getLocale())}>
        {t("最近加载于 {date}", { date: dateLabel(item.lastUsedAtMs) })}
      </time>}
    </div>
    {item.published && <span className="cete_hint">{t("共享内容由用户单独填写，原文不会带入。来源变更后需重新共享。")}</span>}
    <div className="cete_memory_links">
      {onSource && item.sourceSession && <button type="button" className="cete_memory_link cete_memory_source" title={t("查看原消息")} onClick={onSource}>
        {t("来自「{name}」", { name: item.sourceSession.title || (item.sourceSession.legacy ? t("原有会话") : t("新会话")) })}
      </button>}
      {lesson && <button type="button" className="cete_memory_link" title={item.lessonTaskId}
        aria-expanded={panel === 'source'} onClick={() => toggle('source')}>
        {panel === 'source' ? t("收起来源") : t("查看来源")}<Icon name="chevronDown" size={14} />
      </button>}
      {item.hasHistory && <button type="button" className="cete_memory_link"
        title={t("仅保留最近 5 个旧版本。旧版本不参与自动召回。")}
        aria-label={panel === 'history' ? t("收起修订记录") : t("修订记录")}
        aria-expanded={panel === 'history'} onClick={() => toggle('history')}>
        {t("修订记录")}<Icon name="chevronDown" size={14} />
      </button>}
      {close}
    </div>
    {item.judgmentCounts && <JudgmentHistory item={item} reload={reload} />}
    {panel === 'history' && item.hasHistory && <RevisionHistory item={item} onEdit={onEdit} />}
    {panel === 'source' && lesson && <LessonHistory item={item} />}
  </div>
}
