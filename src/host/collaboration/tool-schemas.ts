import type { ToolSchema } from '@deepseek-ai/dsh-llm'

export const CETE_DM_TOOL_SCHEMA: ToolSchema = {
  name: 'cete_dm',
  description: 'Privately consult or delegate a sub-task to another teammate Bot and receive their reply directly without cluttering public threads or mutating their standalone 1:1 history.',
  parameters: {
    type: 'object',
    properties: {
      bot: {
        type: 'string',
        description: 'Target teammate Bot name or ID (cannot be yourself or a room).',
      },
      message: {
        type: 'string',
        description: 'State the assignment, necessary context and requested deliverable. A brief courteous closing is fine. Do not send a separate message just to thank or acknowledge a teammate.',
      },
    },
    required: ['bot', 'message'],
    additionalProperties: false,
  },
}

export const CETE_HANDOFF_TOOL_SCHEMA: ToolSchema = {
  name: 'cete_handoff',
  description: 'Explicitly transfer the public speaking floor in this Team Room to another room teammate so they reply publicly next. Use ONLY when that teammate should genuinely present the next public reply; do NOT use for thanking or casual references.',
  parameters: {
    type: 'object',
    properties: {
      bot: {
        type: 'string',
        description: 'Target room teammate Bot name or ID to take the next public turn.',
      },
      reason: {
        type: 'string',
        description: 'Brief context or instruction for what the teammate should address publicly.',
      },
    },
    required: ['bot', 'reason'],
    additionalProperties: false,
  },
}

export const CETE_DELEGATE_ASYNC_TOOL_SCHEMA: ToolSchema = {
  name: 'cete_delegate_async',
  description: 'Assign a background asynchronous task to a teammate Bot and return immediately with a taskId. The teammate works independently without a fixed total-duration cutoff (only an inactivity stall threshold) and posts results directly to this channel & Inbox, automatically triggering dependent tasks or waking the coordinator when done. NEVER pass a Cete taskId to DSH wait_agent; finish your turn after delegating.',
  parameters: {
    type: 'object',
    properties: {
      bot: {
        type: 'string',
        description: 'Target teammate Bot name or ID.',
      },
      objective: {
        type: 'string',
        description: 'Clear, self-contained task objective, artifact paths, and deliverable expectations.',
      },
      dependsOnTaskIds: {
        type: 'array',
        items: { type: 'string' },
        description: 'Optional list of upstream Cete taskIds that must complete before this task automatically starts (e.g. QA waiting on Dev).',
      },
      autoNotifyMe: {
        type: 'boolean',
        description: 'When true (default in rooms), automatically wake you up to review/advance once this task (and any sibling tasks) settle.',
      },
    },
    required: ['bot', 'objective'],
    additionalProperties: false,
  },
}

export const CETE_TASK_STATUS_TOOL_SCHEMA: ToolSchema = {
  name: 'cete_task_status',
  description: 'Check the status and result of a delegated task by taskId, or list recent tasks in the current conversation.',
  parameters: {
    type: 'object',
    properties: {
      taskId: {
        type: 'string',
        description: 'Optional specific task ID to inspect. Omit to list recent tasks.',
      },
    },
    additionalProperties: false,
  },
}
