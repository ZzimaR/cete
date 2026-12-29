import { readTodos, TODO_TOOL, todoStatuses } from '@cete/contracts/plan.ts'
import type { Tool } from './files.ts'

/** The list lives in the call itself. The step log hands it to the interface. */
export const todoTool = (): Tool => ({
  name: TODO_TOOL,
  description: [
    'Show the user the steps of your work as a checklist, and tick them off as you go.',
    'Every call replaces the whole list. Keep one step in_progress while you work, and mark it completed as soon as it is done and checked. Add steps you discover and drop those that no longer apply.',
    'Name each step by its result in a few words, in the language of the user\'s request.',
  ].join(' '),
  parameters: {
    type: 'object',
    properties: {
      todos: {
        type: 'array',
        description: 'The whole list in order.',
        items: {
          type: 'object',
          properties: { content: { type: 'string' }, status: { type: 'string', enum: [...todoStatuses] } },
          required: ['content', 'status'],
          additionalProperties: false,
        },
      },
    },
    required: ['todos'],
    additionalProperties: false,
  },
  concurrent: true,
  async execute(args) {
    const items = readTodos(args)
    if (!items) throw Error(`Send every step as { content, status }, with status ${todoStatuses.join(', ')}.`)
    const done = items.filter(item => item.status === 'completed').length
    return items.length ? `Shown to the user. ${done} of ${items.length} steps are completed.` : 'The list is empty and hidden.'
  },
})
