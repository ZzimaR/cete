import type { ToolStep } from '@cete/contracts/types.ts'
import { TODO_TOOL } from '@cete/contracts/plan.ts'
import { t } from '../../i18n/index.ts'

const collaborationNames = {
  cete_handoff: '移交发言',
  cete_delegate_async: '派发后台任务',
  cete_task_status: '查询任务状态',
} as const

const stepNames: Readonly<Record<string, string>> = {
  ...collaborationNames,
  cete_dm: '协作私信',
  list: '列目录',
  read: '读取',
  write: '新建文件',
  edit: '修改文件',
  grep: '检索',
  glob: '查找文件',
  git_diff: '查看变更',
  command_output: '查看命令输出',
  compact_context: '整理上下文',
  web_search: '搜索网页',
  web_fetch: '读取网页',
  subagent: '子智能体',
  [TODO_TOOL]: '更新步骤',
  apply_patch: '应用补丁',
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

const childLabel = '启动子智能体'
const activityLabels: Record<Activity, { running: string; count: string; finished?: string }> = {
  command: { running: '运行命令', count: '执行命令 {count} 次', finished: '执行命令' },
  read: { running: '读取文件', count: '读取 {count} 次', finished: stepNames.read },
  edit: { running: stepNames.edit!, count: '编辑 {count} 次', finished: '编辑' },
  search: { running: '查找文件与内容', count: '检索 {count} 次', finished: stepNames.grep },
  web: { running: '查询网页', count: '查询网页 {count} 次' },
  image: { running: '查看图片', count: '查看图片 {count} 次' },
  delegate: { running: collaborationNames.cete_delegate_async, count: '派发任务 {count} 次' },
  consult: { running: '请教队友', count: '请教队友 {count} 次' },
  handoff: { running: collaborationNames.cete_handoff, count: '接力 {count} 次' },
  child: { running: '子智能体处理中', count: '已派出子智能体 {count} 次' },
  other: { running: '调用工具', count: '调用工具 {count} 次' },
}

const speakerNames: Readonly<Record<string, string>> = {
  ...collaborationNames,
  [TODO_TOOL]: '更新步骤',
  cete_dm: '正在私信其他智能体…',
  subagent: childLabel,
  subagent_fork: childLabel,
}

export function speakerToolLabel(name: string): string {
  return Object.hasOwn(speakerNames, name) ? t(speakerNames[name]!) : t('调用 {name}', { name })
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
