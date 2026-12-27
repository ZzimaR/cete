import { JudgmentHistory } from './JudgmentFeedback.tsx'
import { defaultUse } from '../../shared/memory-use.ts'
import { MemoryUseHint } from './MemoryUseHint.tsx'
import { RuleText } from './LessonRule.tsx'
import { useEffect, useState } from 'react'
import { ShareDecision } from './ShareDecision.tsx'
import type { MemoryRecord, PublicBotRecord } from '../../shared/types.ts'
import { ceteApi } from '../api.ts'
import { getLocale, t } from '../i18n.ts'
import { Icon } from '../icons.tsx'
import { LessonHistory } from './LessonOrigin.tsx'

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

export function MemoryDetails({ item, onEdit, reload, onSource, rooms = [] }: Props & { reload: () => void; onSource?: (item: MemoryRecord) => void; rooms?: PublicBotRecord[] }) {
  const [panel, setPanel] = useState<'details' | 'history' | 'source' | 'publish'>()
  const source = item.lessonTaskId && item.sourceConversationId && item.scopeId
  const updated = new Date(item.updatedAtMs)
  const active = item.status === 'active' && (item.expiresAtMs ?? Infinity) > Date.now()
  const canShare = active && item.scope !== 'user' && !item.published && !item.lessonKind &&
    (item.publications?.length || (!item.recallPaused && rooms.some(room => room.id !== item.scopeId)))
  return <>
    <div className="cete_memory_meta">
      {active && item.recallPaused && <MemoryUseHint advice={{ action: 'ask', reason: 'conflict' }} />}
      {active && !!item.judgmentHealth?.conflict && <strong className="cete_memory_conflict">
        {t("{count} 项判断有分歧，暂不引用", { count: item.judgmentHealth.conflict })}
      </strong>}
      <time title={updated.toLocaleString(getLocale())}>{t("更新于 {date}", { date: dateLabel(item.updatedAtMs) })}</time>
      {onSource && item.sourceSession && <button type="button" className="cete_memory_link cete_memory_source" title={t("查看原消息")}
        onClick={() => onSource(item)}>
        {t("来自「{name}」", { name: item.sourceSession.title || (item.sourceSession.legacy ? t("原有会话") : t("新会话")) })}
      </button>}
      <div className="cete_memory_links">
        {!!canShare && <button type="button" className="cete_memory_link" aria-expanded={panel === 'publish'}
          onClick={() => setPanel(panel === 'publish' ? undefined : 'publish')}>
          {item.publications?.length ? t("已共享到 {count} 个群", { count: item.publications.length }) : t("共享结论")}
        </button>}
        <button type="button" className="cete_memory_link cete_memory_toggle" aria-expanded={!!panel && panel !== 'publish'}
          onClick={() => setPanel(panel && panel !== 'publish' ? undefined : 'details')}>
          {t("详情")}<Icon name="chevronDown" size={14} />
        </button>
      </div>
    </div>
    {!!canShare && panel === 'publish' && <ShareDecision key={item.updatedAtMs} item={item} rooms={rooms}
      changed={() => { setPanel(undefined); reload() }} />}
    {panel && panel !== 'publish' && <div className="cete_memory_meta">
      {active && !item.recallPaused && <MemoryUseHint advice={defaultUse(item)} brief />}
      <SupportLabel item={item} />
      {item.published && <span className="cete_hint">{t("共享内容由用户单独填写，原文不会带入。来源变更后需重新共享。")}</span>}
      {!item.lessonKind && <span>{t("重要度 {score}/5", { score: item.importance })}</span>}
      {item.lastUsedAtMs && <time title={new Date(item.lastUsedAtMs).toLocaleString(getLocale())}>
        {t("最近加载于 {date}", { date: dateLabel(item.lastUsedAtMs) })}
      </time>}
      {(source || item.hasHistory) && <div className="cete_memory_links">
        {source && <button type="button" className="cete_memory_link" title={item.lessonTaskId}
          aria-expanded={panel === 'source'} onClick={() => setPanel(panel === 'source' ? 'details' : 'source')}>
          {panel === 'source' ? t("收起来源") : t("查看来源")}<Icon name="chevronDown" size={14} />
        </button>}
        {item.hasHistory && <button type="button" className="cete_memory_link"
          title={t("仅保留最近 5 个旧版本。旧版本不参与自动召回。")}
          aria-label={panel === 'history' ? t("收起修订记录") : t("修订记录")}
          aria-expanded={panel === 'history'} onClick={() => setPanel(panel === 'history' ? 'details' : 'history')}>
          {t("修订记录")}<Icon name="chevronDown" size={14} />
        </button>}
      </div>}
    </div>}
    {panel && item.judgmentCounts && <JudgmentHistory item={item} reload={reload} />}
    {panel === 'history' && item.hasHistory && <RevisionHistory item={item} onEdit={onEdit} />}
    {panel === 'source' && source && <LessonHistory item={item} />}
  </>
}
