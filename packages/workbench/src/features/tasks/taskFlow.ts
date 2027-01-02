import type { CollabTaskRecord as Task } from '@cete/contracts/types.ts'
import { displayTaskObjective, t } from '../../i18n/index.ts'

/** A studio's controls belong to its report, even while a different report is selected. */
export function supportsTaskControls(task: Pick<Task, 'mode' | 'kind'>) {
  return task.mode === 'async' && task.kind !== 'studio'
}

/** A truncated preview cannot establish that two assignments share the same goal. */
export function sameObjective(a: Task, b: Task) {
  return !a.objectiveMore && !b.objectiveMore && a.objective === b.objective
}

export function subject(task: Pick<Task, 'id' | 'objective' | 'kind' | 'studioPhase' | 'decisionFor'>, tooltip = false) {
  const text = displayTaskObjective(task)
  const phase = task.kind === 'studio' && task.studioPhase
  if (!phase) return tooltip ? text : text.trim().split('\n')[0] || task.id
  const label = phase === 'work' ? t('Task work') : t('Review')
  // Older task previews may end before the step line.
  const step = /^Step (\d+\/\d+): /m.exec(text)
  return step ? label + ' · ' + t('Step {count}', { count: step[1]! }) : label
}

export function links(task: Task) {
  return [...new Set([...(task.dependsOnTaskIds ?? []), ...(task.parentTaskId ? [task.parentTaskId] : [])])]
}

/** Members already have their own rows. Trim only a complete routing prefix in the display title. */
export function sharedSubject(tasks: readonly Task[], selected: Task) {
  const full = subject(selected)
  const addressed = new Set(tasks.map(task => '@' + task.ownerName))
  let text = full
  while (addressed.size) {
    const name = [...addressed].find(item => text.startsWith(item + ' '))
    if (!name) return full
    addressed.delete(name)
    text = text.slice(name.length).trimStart()
  }
  return text || full
}

// A chain groups parallel work. Only explicit links create edges, including
// dependencies joining different chains in the same room.
export function taskFlows(tasks: Task[], room: string) {
  const groups = new Map<string, Task[]>()
  const roots = new Map<string, string>()
  function root(key: string): string {
    const parent = roots.get(key)
    if (!parent) return key
    const result = root(parent)
    roots.set(key, result)
    return result
  }
  const local = tasks.filter(task => task.conversationId === room && task.mode === 'async')
  const keys = new Map(local.map(task => [task.id, task.chainId ? 'chain:' + task.chainId : 'task:' + task.id]))
  for (const task of local) {
    const target = root(keys.get(task.id)!)
    for (const id of links(task)) {
      const key = keys.get(id)
      if (key && root(key) !== target) roots.set(root(key), target)
    }
  }
  for (const task of local) {
    const key = root(keys.get(task.id)!)
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(task)
  }
  const active = (tasks: Task[]) => tasks.some(task => ['pending', 'running', 'waiting', 'paused'].includes(task.status))
  return [...groups.values()].sort((a, b) => Number(active(b)) - Number(active(a)))
}

export function layoutFlow(tasks: Task[]) {
  const remaining = new Map(tasks.map(task => [task.id, task]))
  const missing = tasks.some(task => links(task).some(id => !remaining.has(id)))
  const levels: Task[][] = []
  while (remaining.size) {
    const ready = [...remaining.values()].filter(task => !links(task).some(id => remaining.has(id)))
    if (!ready.length) return { levels: [...levels, [...remaining.values()]], missing, cycle: true }
    levels.push(ready.sort((a, b) => a.createdAtMs - b.createdAtMs))
    for (const task of ready) remaining.delete(task.id)
  }
  return { levels, missing, cycle: false }
}
