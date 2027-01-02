import { planFor } from '@cete/contracts/plans.ts'
import { tmpdir } from 'node:os'
import type { DesktopPolicy } from '@cete/contracts/desktop.ts'
import type { Block, Chunk, Input, Message } from '@cete/core/runtime/model.ts'
import type { ProviderUsage } from '@cete/core/turns/telemetry.ts'
import { AcpClient, type AcpContentBlock, type AcpHarnessSpec, type AcpPermissionOption, type AcpPermissionRequest } from './acp.ts'
import type { Approve } from './files.ts'
import type { WorkspaceScope } from './workspace.ts'
import { redactSecrets } from '@cete/contracts/secret-patterns.ts'

const DATA_IMAGE = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/i

function toDataImage(url: string): AcpContentBlock | undefined {
  const match = DATA_IMAGE.exec(url.trim())
  if (!match) return
  return { type: 'image', mimeType: match[1]!.toLowerCase(), data: match[2]! }
}

/** Flatten a Cete message history into ACP prompt content blocks (used for stateless chat turns and first agent turn). */
export function encodeAcpPrompt(messages: readonly Message[], system?: string, includeSystem = true): AcpContentBlock[] {
  const blocks: AcpContentBlock[] = []
  const parts: string[] = []
  if (includeSystem && system?.trim()) {
    parts.push('[System instructions]\n' + system.trim())
  }
  const meaningful = messages.filter(m => m.content.length > 0)
  if (meaningful.length === 1 && meaningful[0]!.role === 'user') {
    const only = meaningful[0]!
    const text = only.content.flatMap(b => b.type === 'text' ? [b.text] : []).join('\n').trim()
    if (parts.length && text) parts.push(text)
    else if (text) parts.push(text)
    if (parts.length) blocks.push({ type: 'text', text: parts.join('\n\n') })
    for (const block of only.content) {
      if (block.type === 'image') {
        const img = toDataImage(block.attachment.url)
        if (img) blocks.push(img)
      }
    }
    return blocks.length ? blocks : [{ type: 'text', text: ' ' }]
  }
  if (meaningful.length > 1) {
    const historyLines: string[] = []
    for (let i = 0; i < meaningful.length; i++) {
      const m = meaningful[i]!
      const text = m.content.flatMap(b => b.type === 'text' ? [b.text] : []).join('\n').trim()
      if (!text && !m.content.some(b => b.type === 'image')) continue
      const label = m.role === 'assistant' ? 'Assistant' : m.role === 'system' ? 'System' : m.role === 'tool' ? 'Tool' : 'User'
      if (text) historyLines.push(`${label}: ${text}`)
      if (i === meaningful.length - 1) {
        for (const block of m.content) {
          if (block.type === 'image') {
            const img = toDataImage(block.attachment.url)
            if (img) blocks.push(img)
          }
        }
      }
    }
    if (historyLines.length) parts.push(historyLines.join('\n\n'))
  }
  if (parts.length) blocks.unshift({ type: 'text', text: parts.join('\n\n') })
  return blocks.length ? blocks : [{ type: 'text', text: ' ' }]
}

/** Pick the best ACP permission option matching an allow or deny decision. */
export function selectPermissionOption(options: readonly AcpPermissionOption[], allow: boolean): string | undefined {
  // A per-operation decision must never grant future requests.
  const kind = allow ? 'allow_once' : 'reject_once'
  const label = allow ? /^(?:allow|approve|accept|yes)(?: once)?$/i : /^(?:reject|deny|cancel|no)(?: once)?$/i
  return options.find(option => option.kind === kind)?.optionId
    ?? options.find(option => !option.kind && label.test(option.name))?.optionId
}

/** Titles can include commands or URLs. Never treat their contents as a permission grant. */
export function mapPermissionKind(rawKind?: string, title?: string): 'create' | 'edit' | 'web' | 'tool' {
  const kind = rawKind?.toLowerCase()
  if (kind === 'create') return 'create'
  if (kind === 'edit' || kind === 'write') return 'edit'
  if (kind === 'web' || kind === 'fetch' || kind === 'web_search') return 'web'
  if ((kind === 'search' || kind === 'tool') && /^(?:web_search|search_web|google_search|web_fetch|fetch_url)$/i.test(title ?? '')) return 'web'
  return 'tool'
}

/** Only an unambiguous local operation can inherit the corresponding built-in tool's grant. */
export function acpAccess(call: AcpPermissionRequest['toolCall'], scope: WorkspaceScope, permits: (tool: string) => boolean) {
  const kind = mapPermissionKind(call?.kind, call?.title)
  if (kind === 'web') {
    const fetch = call?.kind?.toLowerCase() === 'fetch' || /^(?:web_fetch|fetch_url)$/i.test(call?.title ?? '')
    return permits(fetch ? 'web_fetch' : 'web_search') ? kind : 'deny'
  }
  const write = kind === 'create' || kind === 'edit'
  const op = call?.kind?.toLowerCase()
  const tool = kind === 'create' || op === 'write' ? 'write' : kind === 'edit' ? 'edit'
    : op === 'search' || op === 'grep' ? 'grep' : op === 'read' || op === 'list' || op === 'glob' ? op : undefined
  if (!tool) return 'tool'
  if (!permits(tool)) return 'deny'
  const args = call?.rawInput
  if (!args || typeof args !== 'object' || Array.isArray(args)) return 'tool'
  const entries = Object.entries(args)
  if (entries.some(([key]) => /^(?:command|script|patch|edits|files|paths|operations)$/i.test(key))) return 'tool'
  const paths = entries.filter(([key]) => /(?:path|file|directory|folder|cwd)$/i.test(key))
  if (paths.length !== 1 || typeof paths[0]![1] !== 'string') return 'tool'
  try { scope.resolveFile(paths[0]![1], write) } catch { return 'deny' }
  return write ? kind : 'read'
}

/** Stateless ACP model stream for Chat mode, room replies, and background tasks (tools disabled). */
export async function* acpModelStream(
  harness: AcpHarnessSpec,
  input: Input,
  options: {
    modelId: string
    version?: string
    onContextWindow?: (size: number) => void
  },
): AsyncGenerator<Chunk> {
  const launch = await harness.resolve()
  if (!launch) throw Error('This plugin model engine is disabled or unavailable. Check Plugins settings.')
  const client = AcpClient.spawn(launch.command, launch.args, {
    cwd: launch.cwd ?? tmpdir(),
    env: launch.env,
    onClose: launch.release, metaKey: planFor(harness.id)?.metaKey,
  })

  // Simple async queue to bridge push-based ACP updates into an AsyncGenerator.
  const queue: Chunk[] = []
  let wake: (() => void) | undefined
  let done = false
  let failure: Error | undefined
  const push = (chunk: Chunk) => {
    queue.push(chunk)
    wake?.()
    wake = undefined
  }
  const finishQueue = (error?: Error) => {
    done = true
    failure = error
    wake?.()
    wake = undefined
  }

  const chatGuard = 'Answer directly in text without invoking local file, shell, or editing tools.'
  const combinedSystem = [input.system?.trim(), chatGuard].filter(Boolean).join('\n\n')

  const task = (async () => {
    try {
      await client.initialize(options.version, input.signal)
      const { sessionId } = await client.newSession({
        cwd: launch.cwd ?? tmpdir(),
        ...(client.supportsSystemPromptAppend ? { systemPromptAppend: combinedSystem } : {}),
      }, input.signal)
      await client.setModel(sessionId, options.modelId, input.signal)
      await client.setMode(sessionId, 'default', input.signal)
      const blocks = encodeAcpPrompt(input.messages, combinedSystem, !client.supportsSystemPromptAppend)
      const result = await client.prompt(sessionId, blocks, {
        signal: input.signal,
        onReasoning: text => push({ type: 'reasoning-delta', index: 0, text }),
        onText: text => push({ type: 'text-delta', index: 1, text }),
        onUsage: event => {
          if (event.size) options.onContextWindow?.(event.size)
        },
        onPermission: async req => selectPermissionOption(req.options, false),
      })
      if (result.contextWindow) options.onContextWindow?.(result.contextWindow)
      if (result.usage) push({ type: 'usage', usage: result.usage })
      push({ type: 'finish', reason: { kind: result.stopReason === 'max_tokens' ? 'max-tokens' : 'stop' } })
      finishQueue()
    } catch (error) {
      finishQueue(error instanceof Error ? error : Error('ACP model request failed.'))
    } finally {
      client.close()
    }
  })()

  try {
    while (!done || queue.length > 0) {
      if (queue.length > 0) {
        yield queue.shift()!
        continue
      }
      await new Promise<void>(resolve => { wake = resolve })
    }
    if (failure) throw failure
  } finally {
    client.close()
    await task.catch(() => {})
  }
}

export interface AcpTurnOptions {
  harness: AcpHarnessSpec
  modelId: string
  scope: WorkspaceScope
  permits: (tool: string) => boolean
  cwd: string
  sessionId: string
  policy: DesktopPolicy
  signal: AbortSignal
  systemPrompt: () => string
  approve: Approve
  frame: (value: { type: 'start' } | { type: 'chunk'; chunk: Chunk }) => void
  emit: (type: string, data: unknown) => void
  onContextWindow?: (size: number) => void
  version?: string
}

/**
 * Full ACP agent turn runner for Cete Agent mode.
 * Bridges ACP streaming, tool call visibility, live context windows, and native Cete approval cards.
 */
export function createAcpTurnRunner(options: AcpTurnOptions) {
  const { harness, modelId, cwd, sessionId, policy, signal, frame, emit, approve } = options
  const pending: Message[] = []
  let completion: Promise<void> | undefined
  let finished = false
  let completed = false

  async function run() {
    signal.throwIfAborted()
    const launch = await harness.resolve()
    if (!launch) throw Error('This plugin model engine is disabled or unavailable. Check Plugins settings.')
    const client = AcpClient.spawn(launch.command, launch.args, {
      cwd,
      env: launch.env,
      onClose: launch.release, metaKey: planFor(harness.id)?.metaKey,
    })
    try {
      await client.initialize(options.version, signal)
      const system = options.systemPrompt()
      const { sessionId: acpSessionId } = await client.newSession({
        cwd,
        ...(client.supportsSystemPromptAppend && system ? { systemPromptAppend: system } : {}),
      }, signal)
      await client.setModel(acpSessionId, modelId, signal)
      const modeId = policy === 'danger-full-access' ? 'auto' : 'default'
      await client.setMode(acpSessionId, modeId, signal)

      let turnIndex = 0
      while (pending.length > 0) {
        signal.throwIfAborted()
        const batch = pending.splice(0)
        const blocks = encodeAcpPrompt(batch, system, turnIndex === 0 && !client.supportsSystemPromptAppend)
        turnIndex++
        frame({ type: 'start' })
        let text = ''
        let thinking = ''
        let lastUsage: ProviderUsage | undefined
        const seenTools = new Set<string>()
        const finishedTools = new Set<string>()

        const result = await client.prompt(acpSessionId, blocks, {
          signal,
          onReasoning: delta => {
            thinking += delta
            frame({ type: 'chunk', chunk: { type: 'reasoning-delta', index: 0, text: delta } })
          },
          onText: delta => {
            text += delta
            frame({ type: 'chunk', chunk: { type: 'text-delta', index: 1, text: delta } })
          },
          onToolCall: call => {
            if (seenTools.has(call.id)) return
            seenTools.add(call.id)
            const args = call.rawInput === undefined ? '{}' : typeof call.rawInput === 'string' ? call.rawInput : JSON.stringify(call.rawInput)
            emit('tool/call', { name: call.title, arguments: args, callId: call.id })
          },
          onToolResult: res => {
            if (finishedTools.has(res.id)) return
            finishedTools.add(res.id)
            emit('tool/result', {
              message: {
                role: 'tool',
                toolCallId: res.id,
                isError: res.isError,
                content: [{ type: 'text', text: res.output.slice(0, 60_000) || '(empty)' }],
              },
            })
          },
          onUsage: event => {
            if (event.size) options.onContextWindow?.(event.size)
            if (event.usage) lastUsage = event.usage
          },
          onPermission: async (req: AcpPermissionRequest) => {
            const rawKind = req.toolCall?.kind
            const toolName = req.toolCall?.title || rawKind || 'acp_tool'
            const kind = acpAccess(req.toolCall, options.scope, options.permits)
            if (kind === 'deny') return selectPermissionOption(req.options, false)
            if (kind === 'read' || policy === 'danger-full-access') return selectPermissionOption(req.options, true)
            if (policy === 'read-only' && kind !== 'web') return selectPermissionOption(req.options, false)
            const detail = req.toolCall?.rawInput !== undefined
              ? (typeof req.toolCall.rawInput === 'string' ? req.toolCall.rawInput : JSON.stringify(req.toolCall.rawInput, null, 2))
              : toolName
            const allowed = await approve({
              hostSessionId: sessionId,
              callId: req.toolCall?.toolCallId || `acp-perm-${Date.now()}`,
              tool: toolName,
              kind,
              detail: redactSecrets(detail).slice(0, 2400),
            }, signal).catch(() => false)
            return selectPermissionOption(req.options, allowed)
          },
        })

        if (result.contextWindow) options.onContextWindow?.(result.contextWindow)
        const usage = result.usage ?? lastUsage
        if (usage) frame({ type: 'chunk', chunk: { type: 'usage', usage } })
        frame({ type: 'chunk', chunk: { type: 'finish', reason: { kind: result.stopReason === 'max_tokens' ? 'max-tokens' : 'stop' } } })

        const content: Block[] = []
        if (thinking) content.push({ type: 'reasoning', text: thinking })
        if (text) content.push({ type: 'text', text })
        emit('assistant/message', { message: { role: 'assistant', content }, usage })
        signal.throwIfAborted()
        if (!text && !pending.length) throw Error('Empty response from the model.')
      }
      finished = true
    } finally {
      client.close()
    }
  }

  const enqueue = (message: Message) => {
    if (finished || signal.aborted) return false
    pending.push(message)
    return true
  }

  return {
    followup: enqueue,
    steer: enqueue,
    whenIdle() {
      if (completed && signal.aborted) return Promise.reject(signal.reason)
      return completion ??= Promise.resolve().then(run).then(() => { completed = true }).finally(() => {
        finished = true
        pending.length = 0
      })
    },
  }
}
