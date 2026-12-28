import { useState } from 'react'
import type { MemoryRecord, PublicBotRecord } from '@cete/contracts/types.ts'
import { getLocale, t } from '../../i18n/index.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { MenuButton, MenuItem } from '../../components/ui/Menu.tsx'
import { lessonLabel } from './LessonOrigin.tsx'
import { RuleText } from './LessonRule.tsx'
import { MemoryDetails, MemoryDiff, type DetailsPanel } from './MemoryDetails.tsx'
import { LifetimeBadge } from './MemoryLifetime.tsx'
import { MemoryUseHint } from './MemoryUseHint.tsx'

export type MemoryAction = 'pin' | 'archive' | 'restore' | 'remove' | 'approve' | 'dismiss' | 'replace'

function day(ms: number) {
  const year = new Date(ms).getFullYear() === new Date().getFullYear() ? undefined : 'numeric'
  return new Date(ms).toLocaleDateString(getLocale(), { year, month: 'short', day: 'numeric' })
}

/** The original wording, with only the sentences that were corrected later struck through. */
function Quote({ item }: { item: MemoryRecord }) {
  if (!item.correctedBy) return item.content
  const parts: React.ReactNode[] = []
  let at = 0
  for (const [start, end] of item.correctedBy.spans) {
    parts.push(item.content.slice(at, start), <del key={start}>{item.content.slice(start, end)}</del>)
    at = end
  }
  return <>{parts}{item.content.slice(at)}</>
}

export function MemoryRow({ item, expired, searching, rooms, onAction, onEdit, onDelete, onSource, reload }: {
  item: MemoryRecord
  expired: boolean
  searching: boolean
  rooms: PublicBotRecord[]
  onAction: (item: MemoryRecord, action: MemoryAction) => void
  onEdit: (item: MemoryRecord, text?: string) => void
  onDelete: (item: MemoryRecord) => void
  onSource?: (item: MemoryRecord) => void
  reload: () => void
}) {
  const [panel, setPanel] = useState<DetailsPanel>()
  const live = item.status === 'active' && !expired
  const pending = item.status === 'pending'
  const lapsed = (item.expiresAtMs ?? Infinity) <= Date.now()
  const paused = !lapsed && item.status === 'active' && item.recallPaused
  const conflicts = lapsed || item.status !== 'active' ? 0 : item.judgmentHealth?.conflict ?? 0
  const alternatives = item.suggestedAction === 'add' && !!item.targetMemoryId && !!item.previousContent
  const pinLabel = item.pinned ? t("取消置顶") : t("置顶")
  const canShare = live && !lapsed && item.scope !== 'user' && !item.published && !item.lessonKind &&
    !!(item.publications?.length || (!item.recallPaused && rooms.some(room => room.id !== item.scopeId)))
  const source = onSource && item.sourceSession ? () => onSource(item) : undefined
  const fromDm = item.scope === 'bot' && !item.dmOnly && !item.sessionOnly && !item.lessonKind &&
    !!item.scopeId && item.sourceConversationId === item.scopeId
  const tags = searching && !item.lessonKind ? item.tags ?? [] : []
  const notes = item.pinned || item.lessonKind || item.published || item.publications?.length || fromDm || item.expiresAtMs != null ||
    paused || conflicts || tags.length
  return <article className="cete_memory_card" data-live={live || undefined} data-open={!!panel || undefined}>
    <div className="cete_memory_main">
      {item.previousContent ? <MemoryDiff item={item} />
        : <div className="cete_memory_content">{item.lessonKind ? <RuleText content={item.content} /> : <Quote item={item} />}</div>}
      {item.correctedBy && <div className="cete_memory_now">{t("已更正为：{text}", { text: item.correctedBy.content })}</div>}
      {item.suggestedPinned !== undefined && <div className="cete_hint">
        {t("确认后将{action}此记忆", { action: item.suggestedPinned ? t("置顶") : t("取消置顶") })}
      </div>}
      {pending && !alternatives && item.previousContent && (item.suggestedAction === 'archive' || item.content !== item.previousContent) &&
        <div className="cete_hint">{t("待确认期间暂停引用原记录，忽略后恢复。")}</div>}
      {!!notes && <div className="cete_memory_notes">
        {item.pinned && <span><Icon name="pin" size={13} />{t("已置顶")}</span>}
        {item.lessonKind && <span className="cete_lesson_source" data-kind={item.lessonKind}>{lessonLabel(item.lessonKind)}</span>}
        {item.lessonKind && pending && <span>{t("待确认")}</span>}
        {item.published && <span>{t("已共享")}</span>}
        {!!item.publications?.length && <span>{t("已共享到 {count} 个群", { count: item.publications.length })}</span>}
        {fromDm && <span>{t("来自单聊 · 群聊可用")}</span>}
        <LifetimeBadge item={item} />
        {paused && <MemoryUseHint advice={{ action: 'ask', reason: 'conflict' }} />}
        {!!conflicts && <strong className="cete_memory_conflict">{t("{count} 项判断有分歧，暂不引用", { count: conflicts })}</strong>}
        {tags.map(tag => <span key={tag}>#{tag}</span>)}
      </div>}
      {!live && <div className="cete_memory_actions">
        {pending ? <>
          {alternatives && <button type="button" className="cete_btn" disabled={lapsed}
            onClick={() => onAction(item, 'replace')}>{t("替换原记录")}</button>}
          <button type="button" className={alternatives ? 'cete_btn' : 'cete_btn cete_btn_primary'} disabled={lapsed}
            onClick={() => onAction(item, 'approve')}>
            {item.suggestedAction === 'update' || item.suggestedAction === 'merge' ? t("确认更新")
              : item.suggestedAction === 'archive' ? t("确认归档")
              : alternatives ? t("两条都留") : item.lessonKind ? t("确认记住") : t("确认新增")}
          </button>
          <button type="button" className="cete_btn" onClick={() => onAction(item, 'dismiss')}>{t("忽略")}</button>
        </> : item.status === 'archived' ? <>
          {!item.published && <button type="button" className="cete_btn" onClick={() => onAction(item, 'restore')}>{t("恢复")}</button>}
          <button type="button" className="cete_btn" onClick={() => onDelete(item)}>{t("永久删除")}</button>
        </> : <>
          {!item.published && <button type="button" className="cete_btn" onClick={() => onEdit(item)}>{t("重新启用")}</button>}
          <button type="button" className="cete_btn" onClick={() => onAction(item, 'archive')}>{t("归档")}</button>
        </>}
      </div>}
    </div>
    <div className="cete_memory_side">
      <time title={new Date(item.createdAtMs).toLocaleString(getLocale())}>{day(item.createdAtMs)}</time>
      <div className="cete_memory_tools">
        {live && <>
          {source && <button type="button" className="cete_icon_btn" title={t("查看原消息")} aria-label={t("查看原消息")} onClick={source}>
            <Icon name="external" size={15} /></button>}
          <button type="button" className="cete_icon_btn" title={pinLabel} aria-label={pinLabel} data-active={item.pinned}
            onClick={() => onAction(item, 'pin')}><Icon name="pin" size={15} /></button>
          {!item.published && <button type="button" className="cete_icon_btn" title={t("编辑")} aria-label={t("编辑")}
            onClick={() => onEdit(item)}><Icon name="edit" size={15} /></button>}
        </>}
        <MenuButton label={t("更多操作")} className="cete_icon_btn cete_memory_more">{() => <>
          {source && <MenuItem touch={live} icon="external" onClick={source}>{t("查看原消息")}</MenuItem>}
          {live && <MenuItem touch icon="pin" onClick={() => onAction(item, 'pin')}>{pinLabel}</MenuItem>}
          {live && !item.published && <MenuItem touch icon="edit" onClick={() => onEdit(item)}>{t("编辑")}</MenuItem>}
          <MenuItem icon="file" onClick={() => setPanel('details')}>{t("详情")}</MenuItem>
          {canShare && <MenuItem icon="users" onClick={() => setPanel('publish')}>
            {item.publications?.length ? t("管理共享") : t("共享结论")}
          </MenuItem>}
          {live && <MenuItem icon="archive" onClick={() => onAction(item, 'archive')}>{t("归档")}</MenuItem>}
        </>}</MenuButton>
      </div>
    </div>
    {panel && <MemoryDetails item={item} panel={panel} setPanel={setPanel} rooms={rooms} reload={reload}
      onSource={source} onEdit={text => onEdit(item, text)} />}
  </article>
}
