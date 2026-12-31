import type { useSessionMenu } from './SessionNavigation.tsx'
import { SessionMarks } from './SessionActions.tsx'
import type { ReactNode } from 'react'
import { displayTaskMessage, t } from '../../i18n/index.ts'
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

/** The sessions of one agent or room, under the projects they belong to. */
export function ProjectSessions({ bindings, openMenu, groups, current, preview, titleFor, room, sessionUnread, mark, open, start, isFolded, toggle }: {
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
        return <div key={row.id} className="cete_session_wrap">
          <button type="button" {...bindings(row)} className="cete_session_row cete_tree_session"
            aria-current={row.id === current} title={[titleFor(row), path].filter(Boolean).join('\n')} onClick={() => open(row)}>
            <span className="cete_tree_session_text">
              <span>{titleFor(row)}</span>
              {preview && row.lastPreview && <em>{displayTaskMessage(row.lastPreview)}</em>}
            </span>
            {!headed && path && <span className="cete_session_folder" title={path}>
              <Icon name="folder" size={12} /><bdi>{projectName(path, folders)}</bdi>
            </span>}
            <SessionMarks row={row} />
            <UnreadMark room={room} count={sessionUnread(row)} />
            {mark(row, 12)}
            <small>{row.draft || row.hasDraft ? t("Draft") : relativeTime(row.lastAtMs, true)}</small>
          </button>
          <button type="button" className="cete_icon_btn cete_session_more" title={t("More actions")} aria-label={t("More session actions")}
            onClick={event => { event.stopPropagation(); openMenu(row, event.currentTarget) }}>
            <Icon name="more" size={13} />
          </button>
        </div>
      })}
    </div>
  })
}
