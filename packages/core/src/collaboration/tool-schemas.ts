import { toolParameters, type ToolSchema } from '../tools/index.ts'
import type { ParameterSpec } from '../tools/schema.ts'

const OBJECTIVE_DESCRIPTION = 'Copy the assigned inputs and output requirements exactly. Do not append extra instructions or suggest answers.'
export const CONSULTATION_TOOL_NAME = 'cete_dm'

const questionParameters = {
  question: { type: 'string', required: true, description: 'One blocking question and its impact, up to 800 characters. Never request secrets.' },
  options: { type: 'array', items: { type: 'string' }, description: 'Optional, up to six distinct choices of at most 160 characters each. Free text is always available.' },
} as const

export const askUserTool = {
  name: 'cete_ask_user',
  description: 'Pause this background task until the user answers. Call alone, only for a missing decision or fact. Do not request tool approval.',
  parameters: questionParameters,
} as const

type DmRecipient = { id: string, name: string }

export function consultationTool(peers: readonly DmRecipient[], constrainRecipient = false) {
  // Chat offers constrained decoding. Agent resolves membership at dispatch
  // so revoked/self/out-of-room recipients keep the domain rejection code.
  return {
    name: CONSULTATION_TOOL_NAME,
    description: 'Ask a teammate privately when requested or when their expertise or access can resolve a specific gap. Check the roster first. A teammate without the required access cannot verify missing evidence.',
    parameters: {
      bot: {
        type: 'string', required: true,
        description: `Available teammates (name or ID): ${peers.map(p => p.name).join(', ')}. Reply to the requester as text.`,
        ...(constrainRecipient ? { enum: [...new Set(peers.flatMap(peer => [peer.name, peer.id]))] } : {}),
      },
      message: { type: 'string', required: true, description: 'Send only the current question, necessary context and requested scope. The reply returns automatically.' },
    },
  } as const
}

const handoffParameters = {
  bot: { type: 'string', required: true, description: 'Target room teammate Bot name or ID to take the next public turn.' },
  reason: { type: 'string', required: true, description: OBJECTIVE_DESCRIPTION },
} as const

export const handoffTool = {
  name: 'cete_handoff',
  description: 'Schedule the next public speaker (公开接力). Call once per requested speaker before finishing your own reply. A written @mention cannot do this. Never use for private consultation, attribution or thanks.',
  parameters: handoffParameters,
} as const

const delegationParameters = {
  bot: { type: 'string', required: true, description: 'Teammate name or ID.' },
  inspectOnly: { type: 'boolean', required: true, description: 'True for read-only inspection without shell or delegation.' },
  firstLineChoices: { type: 'array', required: true, items: { type: 'string' },
    description: 'For an explicit first-line decision, copy all options in order. Use [] for all other formats.' },
  objective: { type: 'string', required: true, description: 'One concrete deliverable. Preserve assigned inputs, constraints and format. Specify permitted changes and evidence needed. Do not suggest the answer.' },
  reviewer: { type: 'string', description: 'Optional in rooms only. Name or ID of another member to independently check this delivery read-only before publication or dependent work.' },
  reviewReworks: { type: 'integer', description: 'With reviewer, allow 0–3 revisions before pausing. Default 1. Choose by risk, budget and user limits.' },
  decision: { type: 'string', description: 'Optional question for you to decide as soon as this result arrives, before the rest finish. Leave the undecided work unscheduled. Omit for ordinary reports.' },
  retryOf: { type: 'string', description: 'Only when asked for a recovery decision, resume that exact task ID. Preserve its requirements. Add dependencies for new evidence if needed.' },
  dependsOnTaskIds: { type: 'array', items: { type: 'string' }, description: 'IDs returned by earlier calls. Wait for all to succeed and receive their results.' },
  autoNotifyMe: { type: 'boolean', description: 'Wake sender when tasks settle. Defaults to true in rooms.' },
} as const

export const delegationTool = {
  name: 'cete_delegate_async',
  description: 'Dispatch background work and return immediately. Results go to the Inbox.',
  parameters: delegationParameters,
} as const

const taskStatusParameters = {
  taskId: { type: 'string', description: 'Task ID. Omit to list recent tasks.' },
  field: { type: 'string', enum: ['objective', 'result'], description: 'Read this field as a page instead of a status summary.' },
  query: { type: 'string', description: 'Optional exact case-sensitive text (up to 200 characters). With taskId and field, fetch one match with surrounding context. Prefer this for names, identifiers or specific evidence. Omit for sequential pages.' },
  offset: { type: 'number', description: 'Start at 0. Pass nextOffset for another page or the next match of the same query. For searches stop at found=false.' },
} as const

export const taskStatusTool = {
  name: 'cete_task_status',
  description: 'Check progress or read task instructions and completed results within this conversation.',
  parameters: taskStatusParameters,
} as const

export function chatToolSchema(tool: { name: string; description: string; parameters: ParameterSpec }): ToolSchema {
  return { ...tool, parameters: toolParameters(tool.parameters, true) }
}

/** Tool results are read by the model, so they are written once in English for Chat and Agent turns. */
export function assignedReceipt(taskId: string, owner: string, timeoutSec = 180, waiting = false, reviewer?: string): string {
  return `Background task ${taskId} is assigned to @${owner}${waiting ? ' and starts when the tasks it depends on finish' : ''}` +
    ` (stops after ${timeoutSec}s without progress, never while it is making progress).` +
    (reviewer ? ` @${reviewer} is already scheduled to review this submission and any revision. Do not assign that review separately.` : '') +
    ' Use this ID in dependsOnTaskIds for any remaining assignments. Finish dispatching before reporting what started. Do not poll or claim completion.'
}

export function handoffReceipt(target: string, reason: string): string {
  return `@${target} speaks publicly after you (reason: ${reason}). End this reply briefly.`
}
