import { legacySessionId } from '@cete/contracts/sessions/catalog.ts'
import type { AttentionSnapshot, PublicBotRecord, TaskActivity } from '@cete/contracts/types.ts'
import { displayRosterName, t } from '../../i18n/index.ts'
import type { RunState } from '../conversation/speakers.ts'
import { activityLabel } from '../conversation/toolActivity.ts'
import { issueText } from './taskIssue.ts'

export interface SessionAction {
  ownerId: string
  taskId?: string
  approvalId?: string
  label: string
  state: 'approval' | 'attention' | 'working' | 'waiting'
}

const priority = { approval: 0, attention: 1, working: 2, waiting: 3 }

/** One projection for the session tree and the workflow. A member may work in several rooms. */
export function sessionActivity(snapshot: AttentionSnapshot, runs: ReadonlyMap<string, RunState | null>,
  bots: ReadonlyMap<string, PublicBotRecord>) {
  const sessions = new Map<string, SessionAction[]>()
  const byTask = new Map<string, SessionAction>()
  const tasks = new Map(snapshot.activity?.map(item => [item.taskId, item]))
  const issues = new Map(snapshot.tasks.map(item => [item.taskId, item]))
  const add = (key: string, action: SessionAction) => {
    const list = sessions.get(key) ?? []
    list.push(action)
    sessions.set(key, list)
    if (action.taskId) byTask.set(action.taskId, action)
  }

  for (const item of snapshot.approvals) {
    const key = item.sessionId ?? legacySessionId(item.targetId)
    add(key, { ownerId: item.botId, taskId: item.taskId, approvalId: item.id, state: 'approval', label: t("Needs your approval") })
  }
  for (const [key, run] of runs) {
    if (!run) continue
    for (const [ownerId, speaker] of run.speakers ?? []) {
      if (sessions.get(key)?.some(item => !item.taskId && item.ownerId === ownerId)) continue
      add(key, { ownerId, label: speaker.label, state: speaker.waiting ? 'waiting' : 'working' })
    }
  }
  function describe(task: TaskActivity): Pick<SessionAction, 'state' | 'label'> {
    const issue = issues.get(task.taskId)
    if (issue) return { state: 'attention', label: issueText(issue) }
    if (task.checking) return { state: 'waiting', label: t("Checking task status…") }
    if (task.status === 'waiting') {
      const names = new Set<string>()
      for (const id of task.dependsOnTaskIds ?? []) {
        const dep = tasks.get(id)
        if (!dep || dep.conversationId !== task.conversationId || dep.sessionId !== task.sessionId) continue
        const owner = bots.get(dep.ownerId)
        if (owner) names.add(displayRosterName(owner))
      }
      return { state: 'waiting', label: names.size ? t("Waiting for {names}", { names: [...names].join(' / ') }) : t("Waiting on dependencies") }
    }
    if (task.status === 'pending') return { state: 'waiting', label: task.reviewPhase === 'plan' ? t("Waiting for review planning")
      : task.reviewPhase ? t("Submitted, awaiting review") : t("Waiting until idle") }
    return { state: task.step?.queued ? 'waiting' : 'working', label: task.reviewPhase === 'plan' ? t("Planning checks")
      : task.reviewPhase ? t("Reviewing") : task.step ? activityLabel(task.step) : t("Working") }
  }
  for (const task of tasks.values()) {
    if (byTask.has(task.taskId) || (task.status === 'paused' && !issues.has(task.taskId))) continue
    add(task.sessionId ?? legacySessionId(task.conversationId), { taskId: task.taskId, ownerId: task.ownerId, ...describe(task) })
  }
  for (const list of sessions.values()) list.sort((a, b) => priority[a.state] - priority[b.state])
  return { sessions, byTask }
}
