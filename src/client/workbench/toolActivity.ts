import type { ToolStep } from '../../shared/types.ts'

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
  return names.get(name) ?? 'other'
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
