import { randomUUID } from 'node:crypto'
import type { Chunk, Message } from '@cete/core/runtime/model.ts'
import { StepLog, type ToolProgress } from '@cete/core/turns/steps.ts'
import { DEFAULT_SUBAGENTS } from '@cete/contracts/tools.ts'
import { tool, type Tool } from './files.ts'

const SHOWN_STEPS = 60
const PROGRESS_MS = 400

export type SubagentKind = 'explore' | 'general'
/** An explorer looks at things. An allowlist also keeps out tools added later. */
export const exploreTools: ReadonlySet<string> = new Set(['read', 'list', 'glob', 'grep', 'git_diff', 'web_search', 'web_fetch'])

const prompts: Record<SubagentKind, string> = {
  explore: 'You are a subagent that finds things out. Search broadly first, then read only what matters. Do not change anything. Report what you found with exact file paths and line numbers or addresses, and say what you could not find.',
  general: 'You are a subagent that carries out one part of a larger task. Do exactly that part and check your result. Report what you did, which files changed, how you checked it, and anything the main agent must know.',
}
export const subagentPrompt = (kind: SubagentKind) => prompts[kind] +
  '\nYou cannot talk to the user, and nobody sees your work except through your last reply, so make it complete and short. Write it in the language of the task.'

/** Runs one child turn on its own record. The host decides about tools, folders and approvals. */
export type OpenSubagent = (options: {
  kind: SubagentKind
  history: Message[]
  emit: (type: string, data: unknown) => void
  frame: (value: { type: 'start' } | { type: 'chunk'; chunk: Chunk }) => void
}) => { steer(message: Message): boolean; whenIdle(): Promise<void>; dispose(): void }

interface Child {
  kind: SubagentKind
  description: string
  history: Message[]
  pending?: string[]
  active?: ReturnType<OpenSubagent>
}

interface SubagentHost {
  limit?: () => number
  changes?: EventTarget
  open: OpenSubagent
  hold(work: Promise<string>): void
  emit: (type: string, data: unknown) => void
  signal: AbortSignal
}

const words = (text: string): Message => ({ role: 'user', content: [{ type: 'text', text }] })

/** Every subagent runs beside the reply that started it. Its report arrives as a message. */
export function subagentTool({ limit = () => DEFAULT_SUBAGENTS, changes, open, hold, emit, signal }: SubagentHost): Tool {
  const children = new Map<string, Child>()

  async function work(id: string, child: Child, callId: string, task: string): Promise<string> {
    const log = new StepLog({ args: 300, result: 200 })
    let last = 0
    const progress = (status: ToolProgress['status'], text?: string) => {
      const now = Date.now()
      if (status === 'running' && now - last < PROGRESS_MS) return
      last = now
      emit('tool/progress', { callId, status, steps: log.steps.slice(-SHOWN_STEPS).map(step => ({ ...step })), text } satisfies ToolProgress)
    }
    let reply = ''
    const heading = `[Subagent report] id ${id}, ${child.kind}, "${child.description}"`
    try {
      const run = child.active = open({
        kind: child.kind, history: child.history,
        // The parent waits for this, so a sign of life here counts for it too.
        frame: () => progress('running'),
        emit(type, data) {
          const value = data as Record<string, unknown>
          if (type === 'tool/call') log.call(value)
          else if (type === 'tool/result') log.result(value, () => false)
          else if (type === 'tool/progress') log.progress(value as unknown as ToolProgress)
          else if (type === 'turn/usage' || type === 'turn/waiting') emit(type, data)
          else if (type === 'assistant/message') {
            emit('turn/usage', { usage: value.usage })
            const { content } = value.message as Message
            const text = content.flatMap(block => block.type === 'text' ? [block.text] : []).join('\n')
            if (text) reply = text
          }
          progress('running')
        },
      })
      run.steer(words(task))
      progress('running')
      await run.whenIdle()
      progress('done', reply)
      return `${heading}\nThis comes from your subagent, not from the user.\n\n${reply}`
    } catch (error) {
      signal.throwIfAborted()
      const reason = error instanceof Error ? error.message : 'Subagent failed'
      progress('error', reason)
      return `${heading}\nIt stopped early: ${reason}${reply ? '\n\nIts last words:\n' + reply : ''}`
    } finally {
      child.active?.dispose()
      child.active = undefined
    }
  }

  const start = tool('subagent', [
    'Hand one part of the task to a subagent that works on its own and reports back. Start independent parts together. Extra tasks queue automatically, so do not wait for a free slot. Subagents cannot start other subagents.',
    'explore only reads and searches. general has your tools and permissions.',
    'It knows nothing about this conversation, so the prompt must contain everything it needs: the goal, the paths, what to return, and that it should or should not change files.',
    'Never let two of them change the same files. Do small things yourself.',
    'This returns at once. The report arrives as a message, so go on with other work, or end your reply to wait for it. Check a report before you rely on it, and tell the user the result, because they do not see the report.',
  ].join(' '), ['description', 'prompt'], async (args, exec) => {
    const text = String(args.prompt).trim()
    if (!text) throw Error('Describe what the subtask should do.')
    if (args.id !== undefined) {
      const child = children.get(String(args.id))
      if (!child) throw Error('This subtask was not found. It is only valid during the reply that started it.')
      if (child.pending) {
        child.pending.push(text)
        return `Updated queued task ${String(args.id)}.`
      }
      if (child.active) {
        if (child.active.steer(words(text))) return `Sent to ${String(args.id)}, which is still working.`
        throw Error('This subtask is wrapping up. Wait for its result before continuing.')
      }
      launch(String(args.id), child, exec.callId, text)
      return `${String(args.id)} continues with your message. Its report arrives when it is done.`
    }
    const kind = args.kind ?? 'general'
    if (kind !== 'explore' && kind !== 'general') throw Error('Subtask type must be explore or general.')
    const id = 'sub-' + randomUUID().slice(0, 6)
    const child: Child = { kind, description: String(args.description).trim().slice(0, 120), history: [] }
    children.set(id, child)
    launch(id, child, exec.callId, text)
    return `Submitted ${id}. Its report arrives when it is done.`
  }, {
    kind: { type: 'string', description: 'explore or general. Defaults to general.' },
    description: { type: 'string', description: 'The part in a few words. The user sees it, so write it in the language of their request.' },
    prompt: { type: 'string', description: 'The complete task.' },
    id: { type: 'string', description: 'Ask an earlier subagent of this reply to go on. It remembers its work.' },
  })

  // One FIFO per reply, shared by new tasks and follow-ups.
  const queue: { start(): void; cancel(): void }[] = []
  let running = 0
  function drain() {
    while (!signal.aborted && queue.length && running < limit()) queue.shift()!.start()
  }
  changes?.addEventListener('change', drain, { signal })
  signal.addEventListener('abort', () => {
    for (const entry of queue.splice(0)) entry.cancel()
  }, { once: true })

  function launch(id: string, child: Child, callId: string, task: string) {
    const pending = child.pending = [task]
    // Register the wait now, but publish progress only after the launch receipt.
    hold(new Promise<string>((resolve, reject) => setTimeout(() => {
      if (signal.aborted) return reject(signal.reason)
      queue.push({
        cancel: () => reject(signal.reason),
        start() {
          running++
          child.pending = undefined
          work(id, child, callId, pending.join('\n\n')).then(resolve, reject).finally(() => {
            running--
            drain()
          })
        },
      })
      drain()
      if (child.pending) emit('tool/progress', { callId, status: 'running', queued: true } satisfies ToolProgress)
    }, 0)))
  }
  start.concurrent = true
  return start
}
