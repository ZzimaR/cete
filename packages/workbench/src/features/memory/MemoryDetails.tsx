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
  return <span className="cete_support" title={t("Last supported {date}. Counts up to 32 first-pass reviews with matching evidence for this version.", { date: new Date(item.lastSupportedAtMs).toLocaleString(getLocale()) })}>
    <Icon name="check" size={14} />{t("Supporting reviews: {count}", { count: item.supportCount })}
  </span>
}

export function MemoryDiff({ item, content = item.content }: { item: MemoryRecord; content?: string }) {
  return <div className="cete_mem_suggest_diff">
    <div className="cete_mem_diff_old"><span>{t("Original")}</span><div>{item.lessonKind ? <RuleText content={item.previousContent ?? ''} /> : item.previousContent}</div></div>
    {item.suggestedAction !== 'archive' && <div className="cete_mem_diff_new"><span>{t("Proposed")}</span><div>{item.lessonKind ? <RuleText content={content} /> : content}</div></div>}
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
  if (!versions) return <div className="cete_hint" role="status">{versions === null ? t("Could not load revisions.") : t("Loading…")}</div>
  return <ol className="cete_version_list">
    {versions.map((version, index) => <li className="cete_version_row" key={index}>
      <div className="cete_version_head">
        <time title={new Date(version.replacedAtMs).toLocaleString(getLocale())}>{t("Before {date}", { date: dateLabel(version.replacedAtMs) })}</time>
        {item.status === 'active' && <button type="button" className="cete_memory_link" onClick={() => onEdit(version.content)}>
          <Icon name="history" size={14} />{t("Edit from this version")}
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
  const close = <button type="button" className="cete_memory_link cete_memory_close" onClick={() => setPanel()}>{t("Collapse")}</button>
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
      {!item.lessonKind && <span>{t("Importance {score}/5", { score: item.importance })}</span>}
      {!item.lessonKind && (item.tags ?? []).map(tag => <span key={tag}>#{tag}</span>)}
      <time title={new Date(item.updatedAtMs).toLocaleString(getLocale())}>{t("Updated {date}", { date: dateLabel(item.updatedAtMs) })}</time>
      {item.lastUsedAtMs && <time title={new Date(item.lastUsedAtMs).toLocaleString(getLocale())}>
        {t("Last loaded {date}", { date: dateLabel(item.lastUsedAtMs) })}
      </time>}
    </div>
    {item.published && <span className="cete_hint">{t("Only the summary you wrote was shared. Share a new one if the source changes.")}</span>}
    <div className="cete_memory_links">
      {onSource && item.sourceSession && <button type="button" className="cete_memory_link cete_memory_source" title={t("View original message")} onClick={onSource}>
        {t("From “{name}”", { name: item.sourceSession.title || (item.sourceSession.legacy ? t("Original session") : t("New session")) })}
      </button>}
      {lesson && <button type="button" className="cete_memory_link" title={item.lessonTaskId}
        aria-expanded={panel === 'source'} onClick={() => toggle('source')}>
        {panel === 'source' ? t("Hide source") : t("View source")}<Icon name="chevronDown" size={14} />
      </button>}
      {item.hasHistory && <button type="button" className="cete_memory_link"
        title={t("The last five previous versions are kept out of automatic recall.")}
        aria-label={panel === 'history' ? t("Hide revisions") : t("Revision history")}
        aria-expanded={panel === 'history'} onClick={() => toggle('history')}>
        {t("Revision history")}<Icon name="chevronDown" size={14} />
      </button>}
      {close}
    </div>
    {item.judgmentCounts && <JudgmentHistory item={item} reload={reload} />}
    {panel === 'history' && item.hasHistory && <RevisionHistory item={item} onEdit={onEdit} />}
    {panel === 'source' && lesson && <LessonHistory item={item} />}
  </div>
}
