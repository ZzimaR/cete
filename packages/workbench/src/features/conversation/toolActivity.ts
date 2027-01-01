import type { ActivityStep, ToolStep } from '@cete/contracts/types.ts'
import { TODO_TOOL } from '@cete/contracts/plan.ts'
import { t } from '../../i18n/index.ts'

const collaborationNames = {
  cete_handoff: 'tool::Hand off',
  cete_delegate_async: 'Dispatch a background task',
  cete_task_status: 'Check task status',
} as const

const stepNames: Readonly<Record<string, string>> = {
  ...collaborationNames,
  cete_dm: 'Agent DM',
  list: 'List',
  read: 'Read',
  write: 'Create file',
  edit: 'Edit files',
  grep: 'tool::Search',
  glob: 'Find files',
  git_diff: 'Inspect diff',
  command_output: 'Check command output',
  compact_context: 'Compact context',
  web_search: 'Search the web',
  web_fetch: 'Read a web page',
  subagent: 'Subagent',
  [TODO_TOOL]: 'Update steps',
  apply_patch: 'Apply patch',
}

// Count observed invocations, never infer files changed or child results from truncated previews.
const categories = {
  command: ['pwsh', 'bash', 'shell', 'exec_command', 'run_command', 'powershell'],
  edit: ['edit', 'write', 'apply_patch', 'str_replace_editor', 'write_file', 'edit_file'],
  read: ['read', 'read_file', 'list', 'list_directory'],
  search: ['grep', 'glob', 'search_files'],
  web: ['web_search', 'web_fetch', 'search_web'],
  image: ['view_image', 'open_image'],
  delegate: ['cete_delegate_async'],
  consult: ['cete_dm'],
  handoff: ['cete_handoff'],
  child: ['subagent', 'subagent_fork', 'spawn_agent'],
} as const
export type Activity = keyof typeof categories | 'other'
const names = new Map<string, Activity>()
for (const key of Object.keys(categories) as Array<keyof typeof categories>) {
  for (const name of categories[key]) names.set(name, key)
}

export function toolActivity(name: string): Activity {
  const direct = names.get(name)
  if (direct) return direct
  const lower = name.trim().toLowerCase()
  if (/^(file|read|view|list)\s+/.test(lower)) return 'read'
  if (/^(search|find|grep|glob)\s+/.test(lower)) return 'search'
  if (/^(edit|write|create|patch|update)\s+/.test(lower)) return 'edit'
  if (/^(run|exec|shell|terminal|command)\s+/.test(lower)) return 'command'
  if (/^(web|fetch|browse)\s+/.test(lower)) return 'web'
  return 'other'
}

const childLabel = 'Starting a subagent'
const activityLabels: Record<Activity, { running: string; count: string; finished?: string }> = {
  command: { running: 'Running command', count: 'Commands run × {count}', finished: 'Run command' },
  read: { running: 'Reading files', count: 'File reads × {count}', finished: stepNames.read },
  edit: { running: stepNames.edit!, count: 'Edits × {count}', finished: 'Edit' },
  search: { running: 'Searching files', count: 'Searches × {count}', finished: stepNames.grep },
  web: { running: 'Checking the web', count: 'Web requests × {count}' },
  image: { running: 'Viewing images', count: 'Image views × {count}' },
  delegate: { running: collaborationNames.cete_delegate_async, count: 'Tasks dispatched × {count}' },
  consult: { running: 'Consulting other agents', count: 'Consultations × {count}' },
  handoff: { running: collaborationNames.cete_handoff, count: 'Handoffs × {count}' },
  child: { running: 'Subagent working', count: 'Subagent dispatches × {count}' },
  other: { running: 'Using tool', count: 'Tool calls × {count}' },
}

const speakerNames: Readonly<Record<string, string>> = {
  ...collaborationNames,
  [TODO_TOOL]: 'Update steps',
  cete_dm: 'Messaging another agent…',
  subagent: childLabel,
  subagent_fork: childLabel,
}

export function activityLabel(step: ActivityStep): string {
  if (step.queued) return t("Waiting until idle")
  if (step.status === 'error') return t("Working")
  if (step.file) {
    const file = step.file
    const done = step.status === 'done'
    if (step.name === 'read') return done ? t("Read {file}", { file }) : t("Reading {file}", { file })
    if (step.name === 'git_diff') return done ? t("Compared {file}", { file }) : t("Comparing {file}", { file })
    return done ? t("Edited {file}", { file }) : t("Editing {file}", { file })
  }
  if (step.status === 'done') return t("Working")
  return toolActivity(step.name) === 'other' ? t("Using tool") : stepActionLabel(step.name, true)
}

export function speakerToolLabel(name: string): string {
  return Object.hasOwn(speakerNames, name) ? t(speakerNames[name]!) : t('Using {name}', { name })
}

export function stepActionLabel(name: string, running: boolean): string {
  const kind = toolActivity(name)
  const labels = activityLabels[kind]
  if (running && kind !== 'other') return t(labels.running)
  if (Object.hasOwn(stepNames, name)) return t(stepNames[name]!)
  if (kind !== 'other' && kind !== 'consult') return t(labels.finished ?? labels.running)
  return t(name.replace(/^mcp__/, '').replace(/__/g, ' · '))
}

export function activityCountLabel(kind: Activity, count: number): string {
  return t(activityLabels[kind].count, { count })
}

export function activityCounts(steps: readonly ToolStep[]) {
  const done = new Map<Activity, number>()
  const active: ToolStep[] = []
  const failed: ToolStep[] = []
  // The user's own refusal is an answer, not a malfunction.
  const declined: ToolStep[] = []
  for (const step of steps) {
    if (step.status === 'running') active.push(step)
    else if (step.declined) declined.push(step)
    else if (step.status === 'error') failed.push(step)
    else {
      const key = toolActivity(step.name)
      done.set(key, (done.get(key) ?? 0) + 1)
    }
  }
  return { done, active, failed, declined }
}
