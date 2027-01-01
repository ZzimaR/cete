import { useId, useLayoutEffect, useRef, useState } from 'react'
import type { CollabTaskRecord as Task } from '@cete/contracts/types.ts'
import { type layoutFlow, links, subject } from './taskFlow.ts'
import { MemberChip } from '../../components/markdown/markdown.tsx'
import { taskStatus } from './TaskProgress.tsx'
import type { SessionAction } from '../attention/sessionActivity.ts'
import { displayBotName, t } from '../../i18n/index.ts'
import { Icon } from '../../components/ui/icons.tsx'

export function FlowGraph({ tasks, selected, onSelect, activity, common, layout }: {
  layout: ReturnType<typeof layoutFlow>
  common: boolean
  activity: ReadonlyMap<string, SessionAction>
  tasks: Task[]; selected: Task; onSelect: (id: string) => void
}) {
  const arrowId = useId()
  const viewport = useRef<HTMLDivElement>(null)
  const mapRef = useRef<HTMLDivElement>(null)
  const [measuredWidth, setMeasuredWidth] = useState(0)
  const { levels, missing, cycle } = layout
  // A simple relay reads as a sequence. Keep every explicit edge for forks, reviews and delegation.
  const sequence = common && !missing && !cycle && levels.every(([task, ...rest], index) => task && !rest.length &&
    !task.acceptance?.reviewer && !task.parentTaskId && (!index ||
    (task.dependsOnTaskIds?.length === 1 && task.dependsOnTaskIds[0] === levels[index - 1]![0]!.id)))
  const rowGap = sequence ? 6 : 28
  const minWidth = Math.max(264, ...levels.map(level => level.length * 136)) + 16
  const width = Math.max(minWidth, measuredWidth)
  useLayoutEffect(() => {
    const el = mapRef.current
    if (!el) return
    const sync = () => {
      const next = Math.round(el.clientWidth)
      if (next > 0) setMeasuredWidth(prev => prev === next ? prev : next)
    }
    sync()
    const observer = new ResizeObserver(sync)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  // In parallel branches stack the two links instead of squeezing out both names.
  const positions = new Map<string, { x: number; y: number; height: number }>()
  let height = 0
  for (const level of levels) {
    const rowHeight = sequence ? 44 : (common ? 72 : 106) + (level.length > 1 && level.some(task => task.acceptance?.reviewer) ? 28 : 0)
    if (height) height += rowGap
    level.forEach((task, col) => positions.set(task.id, {
      x: (col + .5) * (width - 16) / level.length + 8, y: height, height: rowHeight,
    }))
    height += rowHeight
  }
  const position = positions.get(selected.id)
  // A link from the inbox may point into a wide or deep graph. Pan only the map,
  // leaving the surrounding drawer and chat at their own scroll positions.
  useLayoutEffect(() => {
    const view = viewport.current
    const node = view?.querySelector<HTMLElement>('.cete_flow_action[aria-pressed=true]')?.parentElement
    if (!view || !node) return
    const reveal = () => {
      const x = node.offsetLeft
      const y = node.offsetTop + node.parentElement!.offsetTop
      const half = node.offsetWidth / 2 + 5
      if (x - half < view.scrollLeft || x + half > view.scrollLeft + view.clientWidth) {
        view.scrollLeft = x - view.clientWidth / 2
      }
      if (y - 5 < view.scrollTop || y + node.offsetHeight + 5 > view.scrollTop + view.clientHeight) {
        view.scrollTop = y - (view.clientHeight - node.offsetHeight) / 2
      }
    }
    reveal()
    const observer = new ResizeObserver(reveal)
    observer.observe(view)
    return () => observer.disconnect()
  }, [selected.id, position?.x, position?.y, position?.height, width])
  const parentLinks = tasks.some(task => task.parentTaskId && !task.dependsOnTaskIds?.includes(task.parentTaskId))
  return <>
    <div className="cete_flow_scroll" data-sequence={sequence || undefined} ref={viewport}>
      <div className="cete_flow_map" ref={mapRef} style={{ minWidth: minWidth > 288 ? minWidth : undefined, height }}>
        {!sequence && <svg aria-hidden="true" width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
          <defs>
            <marker id={arrowId} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <polygon points="1,1 7,4 1,7" fill="currentColor" />
            </marker>
          </defs>
          {(() => {
            let skipLane = 0
            return tasks.map(task => links(task).map(id => {
              const from = positions.get(id)
              const to = positions.get(task.id)!
              if (!from || from.y >= to.y) return null
              const top = from.y + from.height
              const endY = to.y - 2
              const path = to.y - top === rowGap
                ? `M${from.x} ${top} C${from.x} ${top + 18} ${to.x} ${endY - 18} ${to.x} ${endY}`
                : (() => {
                    const gutter = 4 + (skipLane++ % 4) * 3
                    return `M${from.x} ${top} v10 H${gutter} V${endY - 10} H${to.x} V${endY}`
                  })()
              return <path key={id} d={path} fill="none" stroke="currentColor" strokeWidth="1.6" markerEnd={`url(#${arrowId})`}
                strokeDasharray={task.dependsOnTaskIds?.includes(id) ? undefined : '4 3'} />
            }))
          })()}
        </svg>}
        {levels.map((level, index) => level.map(task => {
          const pos = positions.get(task.id)!
          const reviewer = task.acceptance?.reviewer
          const action = task.status === 'completed' || task.status === 'cancelled' || task.status === 'failed' ? undefined : activity.get(task.id)
          const status = action?.label ?? taskStatus(task)
          const icon = action?.state === 'approval' ? 'shield' : action?.state === 'attention' || task.question ? 'ask'
            : task.status === 'completed' ? 'checkCircle' : task.status === 'failed' ? 'errorCircle'
            : task.status === 'cancelled' ? 'close' : task.status === 'paused' ? 'stop' : 'clock'
          const detail = <small title={status} data-state={action?.state}>
            {!sequence && (task.status === 'running' && (!action || action.state === 'working')
              ? <span className="cete_spinner" /> : <Icon name={icon} size={13} />)}
            <span>{status}</span>
          </small>
          return <div key={task.id} className="cete_flow_node" data-status={task.status} data-common={common || undefined}
            style={{ top: pos.y, height: pos.height, left: pos.x / width * 100 + '%', width: sequence ? '100%' : level.length === 1 ? 'calc(100% - 32px)' : `calc(${(width - 16) / width * 100 / level.length}% - 8px)` }}>
            {sequence && <span className="cete_flow_step" aria-hidden="true">
              {task.status === 'completed' ? <Icon name="check" size={13} strokeWidth={2.4} /> : index + 1}
            </span>}
            <div className="cete_flow_people" data-stacked={level.length > 1 && !!reviewer}>
              <MemberChip id={task.ownerId} name={task.ownerName} />
              {reviewer && <><Icon name="arrowRight" size={12} /><MemberChip {...reviewer} /></>}
            </div>
            <button type="button" className="cete_flow_action" aria-pressed={task.id === selected.id}
              onClick={() => onSelect(task.id)} title={subject(task, true)}
              aria-label={common ? displayBotName(task.ownerId, task.ownerName) + ' · ' + status : undefined}>
              {common ? detail : <strong>{subject(task)}</strong>}
            </button>
            {!common && detail}
          </div>
        }))}
      </div>
    </div>
    {parentLinks && <span className="cete_hint">{t("Solid lines show prerequisites. Dashed lines show delegation.")}</span>}
    {(missing || cycle) && <span className="cete_hint">{cycle ? t("Some links are hidden because of a cycle.") : t("Some related tasks are outside this list. See task history.")}</span>}
  </>
}
