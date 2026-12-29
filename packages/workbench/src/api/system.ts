import type { ApprovalPayload, CommandPayload, SchedulePayload } from '@cete/contracts/requests.ts'
import { cetePaths } from '@cete/contracts/route.ts'
import type {
  ApprovalDecision,
  AttentionSnapshot,
  ScheduledRun,
  ScheduledTask,
  CeteStatusSnapshot,
} from '@cete/contracts/types.ts'
import { fetchJson } from './http.ts'

export const systemApi = {
  usage(range: import('@cete/contracts/usage.ts').Range, change?: import('@cete/contracts/usage.ts').UsageChange) {
    return fetchJson<import('@cete/contracts/usage.ts').UsageReport>(`${cetePaths.usage}?range=` + range,
      change ? { method: 'POST', body: JSON.stringify(change) } : undefined)
  },

  getStatus(): Promise<CeteStatusSnapshot> {
    return fetchJson<CeteStatusSnapshot>(cetePaths.status)
  },

  attention() {
    return fetchJson<AttentionSnapshot>(cetePaths.attention)
  },

  decideApproval(id: string, decision: ApprovalDecision) {
    return fetchJson<AttentionSnapshot>(cetePaths.attention, { method: 'POST', body: JSON.stringify({ id, decision } satisfies ApprovalPayload) })
  },

  stopCommand(id: string) {
    return fetchJson<AttentionSnapshot>(cetePaths.commands, { method: 'POST', body: JSON.stringify({ stop: id } satisfies CommandPayload) })
  },

  async schedules(input?: SchedulePayload) {
    return fetchJson<{ tasks: ScheduledTask[]; runs: ScheduledRun[] }>(cetePaths.schedules,
      input ? { method: 'POST', body: JSON.stringify(input) } : undefined,
    )
  },
}
