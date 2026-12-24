import type { ToolSchema } from '@deepseek-ai/dsh-llm'

export const DM_MESSAGE_DESCRIPTION = 'Send only the current question, necessary context and requested scope. The reply returns automatically.'
export const OBJECTIVE_DESCRIPTION = 'Copy the assigned inputs and output requirements exactly. Do not append extra instructions or suggest answers.'
export const CONSULT_DESCRIPTION = 'Ask a teammate privately when requested or when their expertise or access can resolve a specific gap. Check the roster first. A teammate without the required access cannot verify missing evidence.'

export const questionParameters = {
  question: { type: 'string', required: true, description: 'One blocking question and its impact, up to 800 characters. Never request secrets.' },
  options: { type: 'array', items: { type: 'string' }, description: 'Optional, up to six distinct choices of at most 160 characters each. Free text is always available.' },
} as const

export const CETE_ASK_USER_TOOL_SCHEMA: ToolSchema = {
  name: 'cete_ask_user',
  description: 'Pause this background task until the user answers. Call alone, only for a missing decision or fact. Do not request tool approval.',
  parameters: {
    type: 'object', additionalProperties: false, required: ['question'],
    properties: { question: { type: 'string', description: questionParameters.question.description }, options: questionParameters.options },
  },
}

type DmRecipient = { id: string, name: string }

function dmRecipientValues(peers: readonly DmRecipient[]) {
  return [...new Set(peers.flatMap(peer => [peer.name, peer.id]))]
}

export function createDmToolSchema(peers: readonly DmRecipient[]): ToolSchema {
  return {
    name: 'cete_dm',
    description: CONSULT_DESCRIPTION,
    parameters: {
      type: 'object',
      properties: {
        bot: {
          type: 'string',
          enum: dmRecipientValues(peers),
          description: 'Choose an available teammate by name or ID. Return your answer as text to reply to the requester.',
        },
        message: {
          type: 'string',
          description: DM_MESSAGE_DESCRIPTION,
        },
      },
      required: ['bot', 'message'],
      additionalProperties: false,
    },
  }
}

export const CETE_HANDOFF_TOOL_SCHEMA: ToolSchema = {
  name: 'cete_handoff',
  description: 'Schedule the next public speaker (公开接力). Call once per requested speaker before finishing your own reply. A written @mention cannot do this. Never use for private consultation, attribution or thanks.',
  parameters: {
    type: 'object',
    properties: {
      bot: {
        type: 'string',
        description: 'Target room teammate Bot name or ID to take the next public turn.',
      },
      reason: {
        type: 'string',
        description: OBJECTIVE_DESCRIPTION,
      },
    },
    required: ['bot', 'reason'],
    additionalProperties: false,
  },
}

// Native DSH uses per-field required flags. Chat uses JSON Schema's required list.
export const delegationParameters = {
  bot: { type: 'string', required: true, description: 'Teammate name or ID.' },
  inspectOnly: { type: 'boolean', required: true, description: 'True for read-only inspection without shell or delegation.' },
  firstLineChoices: { type: 'array', required: true, items: { type: 'string' },
    description: 'For an explicit first-line decision, copy all options in order. Use [] for all other formats.' },
  objective: { type: 'string', required: true, description: OBJECTIVE_DESCRIPTION },
  dependsOnTaskIds: { type: 'array', items: { type: 'string' }, description: 'Wait for these upstream Cete tasks.' },
  autoNotifyMe: { type: 'boolean', description: 'Wake sender when tasks settle. Defaults to true in rooms.' },
} as const

export const CETE_DELEGATE_ASYNC_TOOL_SCHEMA: ToolSchema = {
  name: 'cete_delegate_async',
  description: 'Dispatch background work and return immediately. Results go to the Inbox. Never use wait_agent for Cete tasks.',
  parameters: {
    type: 'object',
    properties: Object.fromEntries(Object.entries(delegationParameters).map(([key, field]) => {
      const { required, ...schema } = field as typeof field & { required?: boolean }
      return [key, schema]
    })),
    required: Object.entries(delegationParameters).filter(([, field]) => 'required' in field && field.required).map(([key]) => key),
    additionalProperties: false,
  },
}

export const taskStatusParameters = {
  taskId: { type: 'string', description: 'Task ID. Omit to list recent tasks.' },
  field: { type: 'string', enum: ['objective', 'result'], description: 'Read this field as a page instead of a status summary.' },
  query: { type: 'string', description: 'Optional exact case-sensitive text (up to 200 characters). With taskId and field, fetch one match with surrounding context. Prefer this for names, identifiers or specific evidence. Omit for sequential pages.' },
  offset: { type: 'number', description: 'Start at 0. Pass nextOffset for another page or the next match of the same query. For searches stop at found=false.' },
} as const

export const CETE_TASK_STATUS_TOOL_SCHEMA: ToolSchema = {
  name: 'cete_task_status',
  description: 'Check progress or read task instructions and completed results within this conversation.',
  parameters: { type: 'object', properties: taskStatusParameters, additionalProperties: false },
}
