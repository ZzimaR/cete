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
  const pinLabel = item.pinned ? t("Unpin") : t("Pin")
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
      {item.correctedBy && <div className="cete_memory_now">{t("Corrected to: {text}", { text: item.correctedBy.content })}</div>}
      {item.suggestedPinned !== undefined && <div className="cete_hint">
        {t("This will {action} the memory.", { action: item.suggestedPinned ? t("Pin") : t("Unpin") })}
      </div>}
      {pending && !alternatives && item.previousContent && (item.suggestedAction === 'archive' || item.content !== item.previousContent) &&
        <div className="cete_hint">{t("The original is on hold during review. Dismiss to restore it.")}</div>}
      {!!notes && <div className="cete_memory_notes">
        {item.pinned && <span><Icon name="pin" size={13} />{t("Pinned")}</span>}
        {item.lessonKind && <span className="cete_lesson_source" data-kind={item.lessonKind}>{lessonLabel(item.lessonKind)}</span>}
        {item.lessonKind && pending && <span>{t("Pending")}</span>}
        {item.published && <span>{t("Shared")}</span>}
        {!!item.publications?.length && <span>{t("Shared with {count} room(s)", { count: item.publications.length })}</span>}
        {fromDm && <span>{t("From a DM · Available in rooms")}</span>}
        <LifetimeBadge item={item} />
        {paused && <MemoryUseHint advice={{ action: 'ask', reason: 'conflict' }} />}
        {!!conflicts && <strong className="cete_memory_conflict">{t("Conflicting judgments withheld · {count}", { count: conflicts })}</strong>}
        {tags.map(tag => <span key={tag}>#{tag}</span>)}
      </div>}
      {!live && <div className="cete_memory_actions">
        {pending ? <>
          {alternatives && <button type="button" className="cete_btn" disabled={lapsed}
            onClick={() => onAction(item, 'replace')}>{t("Replace original")}</button>}
          <button type="button" className={alternatives ? 'cete_btn' : 'cete_btn cete_btn_primary'} disabled={lapsed}
            onClick={() => onAction(item, 'approve')}>
            {item.suggestedAction === 'update' || item.suggestedAction === 'merge' ? t("Update")
              : item.suggestedAction === 'archive' ? t("confirm::Archive")
              : alternatives ? t("Keep both") : item.lessonKind ? t("confirm::Remember") : t("Add as new")}
          </button>
          <button type="button" className="cete_btn" onClick={() => onAction(item, 'dismiss')}>{t("Ignore")}</button>
        </> : item.status === 'archived' ? <>
          {!item.published && <button type="button" className="cete_btn" onClick={() => onAction(item, 'restore')}>{t("Resume")}</button>}
          <button type="button" className="cete_btn" onClick={() => onDelete(item)}>{t("Delete permanently")}</button>
        </> : <>
          {!item.published && <button type="button" className="cete_btn" onClick={() => onEdit(item)}>{t("Reactivate")}</button>}
          <button type="button" className="cete_btn" onClick={() => onAction(item, 'archive')}>{t("Archive")}</button>
        </>}
      </div>}
    </div>
    <div className="cete_memory_side">
      <time title={new Date(item.createdAtMs).toLocaleString(getLocale())}>{day(item.createdAtMs)}</time>
      <div className="cete_memory_tools">
        {live && <>
          {source && <button type="button" className="cete_icon_btn" title={t("View original message")} aria-label={t("View original message")} onClick={source}>
            <Icon name="external" size={15} /></button>}
          <button type="button" className="cete_icon_btn" title={pinLabel} aria-label={pinLabel} data-active={item.pinned}
            onClick={() => onAction(item, 'pin')}><Icon name="pin" size={15} /></button>
          {!item.published && <button type="button" className="cete_icon_btn" title={t("Edit")} aria-label={t("Edit")}
            onClick={() => onEdit(item)}><Icon name="edit" size={15} /></button>}
        </>}
        <MenuButton label={t("More actions")} className="cete_icon_btn cete_memory_more">{() => <>
          {source && <MenuItem touch={live} icon="external" onClick={source}>{t("View original message")}</MenuItem>}
          {live && <MenuItem touch icon="pin" onClick={() => onAction(item, 'pin')}>{pinLabel}</MenuItem>}
          {live && !item.published && <MenuItem touch icon="edit" onClick={() => onEdit(item)}>{t("Edit")}</MenuItem>}
          <MenuItem icon="file" onClick={() => setPanel('details')}>{t("Details")}</MenuItem>
          {canShare && <MenuItem icon="users" onClick={() => setPanel('publish')}>
            {item.publications?.length ? t("Manage sharing") : t("Share conclusion")}
          </MenuItem>}
          {live && <MenuItem icon="archive" onClick={() => onAction(item, 'archive')}>{t("Archive")}</MenuItem>}
        </>}</MenuButton>
      </div>
    </div>
    {panel && <MemoryDetails item={item} panel={panel} setPanel={setPanel} rooms={rooms} reload={reload}
      onSource={source} onEdit={text => onEdit(item, text)} />}
  </article>
}
