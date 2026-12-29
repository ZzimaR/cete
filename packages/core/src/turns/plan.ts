import { TODO_TOOL } from '@cete/contracts/plan.ts'

/** What an independent reviewer may use. An allowlist also excludes tools that a host adds later. */
export const inspectTools: ReadonlySet<string> = new Set(['read', 'glob', 'grep', 'list', 'cete_history', 'cete_task_status'])

const researchTools = [
  ...inspectTools, 'git_diff', 'web_search', 'web_fetch',
  'cete_memory_search', 'cete_memory_list', 'cete_skill_list', 'cete_skill_read', 'cete_dm',
]

/** Planning may look things up, but nothing it does changes a file or starts work elsewhere. */
export function planTools(desktop: boolean): ReadonlySet<string> {
  // The Desktop subagent inherits these limits. A host's own subagent may not.
  return new Set(desktop ? [...researchTools, 'subagent'] : researchTools)
}

/** Models skip the checklist when only the tool itself describes it. */
export const checklistPrompt = [
  '\n\n[Checklist]',
  `The user follows your work on a checklist that you keep with \`${TODO_TOOL}\`. Use it whenever the work takes three or more steps, for example finding a cause, changing a file and running the tests. A question or one small change needs none.`,
  '- Call it with your first tool call, before you change anything. When you carry out a plan, its steps are the list.',
  '- Each time a step is done, call it again with that step completed and the next one in_progress, together with your next tool call. Do not save the updates for the end.',
  '- Before your last reply, mark what is done. Leave a step open if it is not.',
].join('\n')

export const planPrompt = [
  '\n\n[Plan mode]',
  'The user wants to agree on a plan before anything changes. Read what you need first, and look things up instead of guessing.',
  'Do not change files, run commands or ask someone else to. Tools for that are switched off, so do not look for a way around it.',
  'Reply with the plan as Markdown. Start with a "# " title that names the result in a few words, then one or two sentences on what will be different afterwards, the numbered steps in order with the files they touch, and how you will check the result. Use "## " for headings below the title. Keep it as short as the task allows.',
  'Decide what you can decide, and write the plan so it can be carried out as it stands, without a condition or an offer left open. Say in one line what you chose where the user may disagree. Only when no sensible choice exists, ask that question instead of giving a plan, without a title or headings.',
  'The user starts the work with a button. That accepts the whole plan as written and ends plan mode, so do not ask whether to begin.',
].join('\n')
