import { readTodos, TODO_TOOL } from '@cete/contracts/plan.ts'
import { permissionIssue } from '@cete/contracts/permissionIssues.ts'
import { redactSecrets } from '@cete/contracts/secret-patterns.ts'
import type { ToolStep } from '@cete/contracts/types.ts'
import { clip } from '../text.ts'

/** A step that works on after its call returned. */
export interface ToolProgress {
  callId: string
  status: ToolStep['status']
  queued?: boolean
  steps?: ToolStep[]
  /** The outcome, once there is one. */
  text?: string
}

interface CallData { callId?: unknown; name?: unknown; arguments?: unknown }
interface ResultData {
  message?: { toolCallId?: string; isError?: boolean; content?: unknown }
  error?: { code?: string; reason?: string; message?: string }
}

function resultText(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .map((block: { type?: string; text?: string } | undefined) => block?.type === 'text' && typeof block.text === 'string' ? block.text : '')
    .filter(Boolean).join('\n')
}

/** Shorten the values, not the text around them, so the preview can still be read as arguments. */
function shortArguments(args: string, limit: number): string {
  if (args.length <= limit) return clip(args, limit)
  try {
    const values: unknown = JSON.parse(args)
    if (values && typeof values === 'object' && !Array.isArray(values)) {
      const each = Math.floor(limit / Math.max(2, Object.keys(values).length))
      const short = JSON.stringify(Object.fromEntries(Object.entries(values).map(([key, value]) =>
        [key, typeof value === 'string' ? clip(value, each) : value])))
      if (short.length <= limit * 1.5) return short
    }
  } catch {
    // Cut arguments that are not JSON like any other text.
  }
  return clip(args, limit)
}

function todosOf(name: string, args: string) {
  if (name !== TODO_TOOL) return
  try { return readTodos(JSON.parse(args)) } catch { return }
}

/** Turns host events into the redacted steps a person sees, for an agent and for its subagents. */
export class StepLog {
  readonly steps: ToolStep[] = []
  private readonly limits: { args: number; result: number }

  constructor(limits = { args: 1200, result: 400 }) {
    this.limits = limits
  }

  call(data: CallData): { step: ToolStep; args: string } {
    const args = redactSecrets(typeof data.arguments === 'string' ? data.arguments : JSON.stringify(data.arguments ?? {}))
    const step: ToolStep = {
      callId: String(data.callId ?? '') || `call-${this.steps.length + 1}`,
      name: String(data.name ?? 'tool'),
      argsPreview: shortArguments(args, this.limits.args),
      status: 'running',
      startedAtMs: Date.now(),
    }
    const todos = todosOf(step.name, args)
    if (todos) {
      for (const earlier of this.steps) delete earlier.todos
      step.todos = todos
    }
    this.steps.push(step)
    return { step, args }
  }

  result({ message, error }: ResultData, declined: (callId: string) => boolean): ToolStep | undefined {
    const step = this.steps.find(item => item.callId === String(message?.toolCallId ?? '')) ??
      this.steps.findLast(item => item.status === 'running')
    if (!step) return
    step.status = message?.isError || error ? 'error' : 'done'
    const reason = error ? [error.code, error.reason || error.message].filter(Boolean).join(': ') : ''
    const text = resultText(message?.content)
    if (step.status === 'error') {
      if (declined(step.callId)) step.declined = true
      step.permissionIssue = permissionIssue(step.name, reason + '\n' + text)
    }
    step.resultPreview = clip(redactSecrets(text || reason), step.name === 'cete_dm' ? 8000 : this.limits.result)
    step.endedAtMs = Date.now()
    return step
  }

  progress({ callId, status, queued, steps, text }: ToolProgress): ToolStep | undefined {
    const step = this.steps.find(item => item.callId === callId)
    if (!step) return
    step.status = status
    if (queued) step.queued = true
    else delete step.queued
    if (steps?.length) step.subSteps = steps
    if (text !== undefined) step.resultPreview = clip(redactSecrets(text), 8000)
    if (status === 'running') delete step.endedAtMs
    else step.endedAtMs = Date.now()
    return step
  }
}
