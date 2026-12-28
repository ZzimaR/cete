import { useLayoutEffect, useRef } from 'react'
import type { CollabTaskRecord as Task } from '@cete/contracts/types.ts'
import { layoutFlow, links } from './taskFlow.ts'
import { MemberChip } from '../../components/markdown/markdown.tsx'
import { taskStatus } from './TaskProgress.tsx'
import { t } from '../../i18n/index.ts'
import { Icon } from '../../components/ui/icons.tsx'

export function subject(task: Task) {
  return task.objective.trim().split('\n')[0] || task.id
}

const nodeHeight = 106
const rowGap = 30

export function FlowGraph({ tasks, selected, onSelect }: {
  tasks: Task[]; selected: Task; onSelect: (id: string) => void
}) {
  const { levels, missing, cycle } = layoutFlow(tasks)
  const width = Math.max(264, ...levels.map(level => level.length * 136)) + 16
  // In parallel branches stack the two links instead of squeezing out both names.
  const positions = new Map<string, { x: number; y: number; height: number }>()
  let height = 0
  for (const level of levels) {
    const rowHeight = nodeHeight + (level.length > 1 && level.some(task => task.acceptance?.reviewer) ? 28 : 0)
    if (height) height += rowGap
    level.forEach((task, col) => positions.set(task.id, {
      x: (col + .5) * (width - 16) / level.length + 8, y: height, height: rowHeight,
    }))
    height += rowHeight
  }
  const viewport = useRef<HTMLDivElement>(null)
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
    <div className="cete_flow_scroll" ref={viewport}>
      <div className="cete_flow_map" style={{ minWidth: width > 288 ? width : undefined, height }}>
        <svg aria-hidden="true" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none">
          {tasks.map(task => links(task).map(id => {
            const from = positions.get(id)
            const to = positions.get(task.id)!
            if (!from || from.y >= to.y) return null
            const top = from.y + from.height
            const path = to.y - top === rowGap
              ? `M${from.x} ${top} C${from.x} ${top + 20} ${to.x} ${to.y - 20} ${to.x} ${to.y}`
              : `M${from.x} ${top} v10 H5 V${to.y - 10} H${to.x} V${to.y}`
            return <path key={id} d={path} fill="none" stroke="currentColor" strokeWidth="1.6"
              strokeDasharray={task.dependsOnTaskIds?.includes(id) ? undefined : '4 3'} />
          }))}
        </svg>
        {levels.map(level => level.map(task => {
          const pos = positions.get(task.id)!
          const reviewer = task.acceptance?.reviewer
          return <div key={task.id} className="cete_flow_node" data-status={task.status}
            style={{ top: pos.y, height: pos.height, left: pos.x / width * 100 + '%', width: level.length === 1 ? 'calc(100% - 32px)' : `calc(${(width - 16) / width * 100 / level.length}% - 8px)` }}>
            <div className="cete_flow_people" data-stacked={level.length > 1 && !!reviewer}>
              <MemberChip id={task.ownerId} name={task.ownerName} />
              {reviewer && <><Icon name="arrowRight" size={12} /><MemberChip {...reviewer} /></>}
            </div>
            <button type="button" className="cete_flow_action" aria-pressed={task.id === selected.id}
              onClick={() => onSelect(task.id)} title={task.objective}>
              <strong>{subject(task)}</strong>
            </button>
            <small title={taskStatus(task)}><span>{taskStatus(task)}</span></small>
          </div>
        }))}
      </div>
    </div>
    {parentLinks && <span className="cete_hint">{t("实线表示前置依赖，虚线表示父任务委派。")}</span>}
    {(missing || cycle) && <span className="cete_hint">{cycle ? t("检测到循环关联，部分连线已隐藏。") : t("部分关联任务不在当前列表，详见任务记录。")}</span>}
  </>
}
