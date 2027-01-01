import type { useSessionMenu } from './SessionNavigation.tsx'
import { SessionMarks } from './SessionActions.tsx'
import { Fragment, type ReactNode, useState } from 'react'
import type { PublicBotRecord } from '@cete/contracts/types.ts'
import type { SessionAction } from '../attention/sessionActivity.ts'
import { displayRosterName, displayTaskMessage, t } from '../../i18n/index.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { relativeTime } from '../../components/ui/time.ts'
import { projectName } from '../workspace/projects.ts'
import type { SessionProjectGroup } from './sessionList.ts'
import type { WorkSession } from './useWorkSessions.ts'

export function UnreadMark({ count, room }: { count: number; room: boolean }) {
  if (!count) return null
  const number = count > 99 ? '99+' : String(count)
  const label = room ? t("{count} unread", { count: number }) : t("Unread messages")
  return <i className="cete_unread" data-count={room || undefined} role="img" title={label} aria-label={label}>
    {room && number}
  </i>
}

export function SessionActivity({ items, bots, room, open }: {
  items: SessionAction[]; bots: ReadonlyMap<string, PublicBotRecord>; room: boolean; open: (item: SessionAction) => void
}) {
  const [more, setMore] = useState(false)
  const limit = 3
  return <div className="cete_session_activity" role="group" aria-label={t("Session activity")}>
    {(more ? items : items.slice(0, limit)).map(item => {
      const owner = bots.get(item.ownerId)
      const name = room ? owner ? displayRosterName(owner) : t("Member") : ''
      const icon = item.state === 'approval' ? 'shield' : item.state === 'attention' ? 'alert' : item.state === 'waiting' ? 'clock' : undefined
      return <button type="button" className="cete_session_action" data-state={item.state}
        key={item.approvalId ?? item.taskId ?? item.ownerId} title={[name, item.label].filter(Boolean).join(' · ')} onClick={() => open(item)}>
        {icon ? <Icon name={icon} size={12} /> : <i aria-hidden="true" />}
        <span className="cete_action_text">
          {name && <strong>{name}</strong>}
          <span>{item.label}</span>
        </span>
      </button>
    })}
    {items.length > limit && <button type="button" className="cete_tree_more" aria-expanded={more} onClick={() => setMore(!more)}>
      {more ? t("Show fewer activities") : t("Show {count} more activities", { count: items.length - limit })}
    </button>}
  </div>
}

export function SessionStamp({ row, summary }: { row: WorkSession; summary?: readonly SessionAction[] }) {
  const first = summary?.[0]
  if (!first || !summary) return <small>{row.draft || row.hasDraft ? t("Draft") : relativeTime(row.lastAtMs, true)}</small>
  const label = t("Session activity ({count})", { count: summary.length }) + ' · ' + first.label
  return <small className="cete_session_stamp" data-state={first.state} title={label} aria-label={label}>
    {first.state === 'working' ? <i aria-hidden="true" /> : <Icon name={first.state === 'waiting' ? 'clock' : 'alert'} size={12} />}
    {summary.length > 1 && summary.length}
  </small>
}

/** The sessions of one agent or room, under the projects they belong to. */
export function ProjectSessions({ bindings, openMenu, groups, current, preview, titleFor, room, sessionUnread, mark, open, start, isFolded, toggle, activityFor, summaryFor }: {
  activityFor: (row: WorkSession) => ReactNode
  summaryFor: (row: WorkSession) => readonly SessionAction[] | undefined
  bindings: ReturnType<typeof useSessionMenu>['bindings']
  openMenu: ReturnType<typeof useSessionMenu>['openMenu']
  groups: SessionProjectGroup[]
  current?: string
  preview: boolean
  titleFor: (row: WorkSession) => string
  room: boolean
  sessionUnread: (row: WorkSession) => number
  mark: (row: WorkSession, size: number) => ReactNode
  open: (row: WorkSession) => void
  start: (group: SessionProjectGroup) => void
  isFolded: (key: string) => boolean
  toggle: (key: string) => void
}) {
  // A single project needs no heading. The conversation itself names its folder.
  const headed = groups.length > 1
  const folders = groups.flatMap(group => group.shown.map(row => row.project?.cwd ?? group.cwd))
  return groups.map(group => {
    const folded = headed && Boolean(group.cwd) && isFolded(group.key)
    const name = projectName(group.cwd, folders)
    return <div key={group.key} className="cete_project_group">
      {headed && group.cwd && <div className="cete_project_head">
        <button type="button" className="cete_project_toggle" aria-expanded={!folded} title={group.cwd} onClick={() => toggle(group.key)}>
          <Icon name="folder" size={13} />
          <span>{name}</span>
          <Icon name={folded ? 'chevronRight' : 'chevronDown'} size={11} />
          {folded && <UnreadMark room={room} count={group.rows.reduce((total, row) => total + sessionUnread(row), 0)} />}
        </button>
        <button type="button" className="cete_icon_btn" title={t("New session in {name}", { name })} onClick={() => start(group)}>
          <Icon name="plus" size={13} />
        </button>
      </div>}
      {!folded && group.shown.map(row => {
        const path = row.project?.cwd ?? group.cwd
        const activity = activityFor(row)
        const summary = summaryFor(row)
        return <Fragment key={row.id}>
          <div className="cete_session_wrap">
            <button type="button" {...bindings(row)} className="cete_session_row cete_tree_session"
              aria-current={row.id === current} title={[titleFor(row), path].filter(Boolean).join('\n')} onClick={() => open(row)}>
              <span className="cete_tree_session_text">
                <span>{titleFor(row)}</span>
                {!activity && !summary && preview && row.lastPreview && <em>{displayTaskMessage(row.lastPreview)}</em>}
              </span>
              {!headed && path && <span className="cete_session_folder" title={path}>
                <Icon name="folder" size={12} /><bdi>{projectName(path, folders)}</bdi>
              </span>}
              <SessionMarks row={row} />
              <UnreadMark room={room} count={sessionUnread(row)} />
              {mark(row, 12)}
              <SessionStamp row={row} summary={summary} />
            </button>
            <button type="button" className="cete_icon_btn cete_session_more" title={t("More actions")} aria-label={t("More session actions")}
              onClick={event => { event.stopPropagation(); openMenu(row, event.currentTarget) }}>
              <Icon name="more" size={13} />
            </button>
          </div>
          {activity}
        </Fragment>
      })}
    </div>
  })
}
