import { tmpdir } from 'node:os'
import type { DesktopPolicy } from '@cete/contracts/desktop.ts'
import type { Block, Chunk, Input, Message } from '@cete/core/runtime/model.ts'
import type { ProviderUsage } from '@cete/core/turns/telemetry.ts'
import { AcpClient, type AcpContentBlock, type AcpHarnessSpec, type AcpPermissionOption, type AcpPermissionRequest } from './acp.ts'
import type { Approve } from './files.ts'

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
  if (allow) {
    return (
      options.find(opt => opt.kind === 'allow_once')?.optionId
      ?? options.find(opt => /allow|approve|yes|accept/i.test(opt.kind ?? '') || /allow|approve|yes|accept/i.test(opt.name))?.optionId
      ?? options[0]?.optionId
    )
  }
  return (
    options.find(opt => opt.kind === 'reject_once')?.optionId
    ?? options.find(opt => /reject|deny|cancel|no/i.test(opt.kind ?? '') || /reject|deny|cancel|no/i.test(opt.name))?.optionId
  )
}

function isWebPermission(rawKind?: string, title?: string): boolean {
  const text = `${rawKind ?? ''} ${title ?? ''}`.toLowerCase()
  return ['fetch', 'web', 'http', 'browser', 'search_web', 'web_search', 'google_search'].some(k => text.includes(k))
}

export function mapPermissionKind(rawKind?: string, title?: string): 'create' | 'edit' | 'web' | 'tool' {
  const kind = (rawKind ?? '').toLowerCase()
  if (isWebPermission(rawKind, title)) return 'web'
  if (kind.includes('create')) return 'create'
  if (['edit', 'write', 'delete', 'move'].some(k => kind.includes(k))) return 'edit'
  if (kind === 'search') return 'web'
  return 'tool'
}

function isReadOnlyKind(rawKind?: string): boolean {
  const kind = (rawKind ?? '').toLowerCase()
  return ['read', 'search', 'list', 'glob', 'grep', 'think', 'plan'].some(k => kind.includes(k))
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
  if (!launch) throw Error('未检测到本机 Antigravity CLI，请在「插件 → Antigravity」中检查安装和登录状态。')
  const client = AcpClient.spawn(launch.command, launch.args, {
    cwd: launch.cwd ?? tmpdir(),
    env: launch.env,
    onClose: launch.release,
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
      finishQueue(error instanceof Error ? error : Error('ACP 模型请求失败。'))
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
    if (!launch) throw Error('未检测到本机 Antigravity CLI，请在「插件 → Antigravity」中检查安装和登录状态。')
    const client = AcpClient.spawn(launch.command, launch.args, {
      cwd,
      env: launch.env,
      onClose: launch.release,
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
            if (policy === 'danger-full-access') return selectPermissionOption(req.options, true)
            if (policy === 'read-only') {
              return selectPermissionOption(req.options, isReadOnlyKind(rawKind) && !isWebPermission(rawKind, toolName))
            }
            // Local read/search inspection never needs an interactive prompt under writable policies.
            if (isReadOnlyKind(rawKind) && !isWebPermission(rawKind, toolName)) {
              return selectPermissionOption(req.options, true)
            }
            const kind = mapPermissionKind(rawKind, toolName)
            const detail = req.toolCall?.rawInput !== undefined
              ? (typeof req.toolCall.rawInput === 'string' ? req.toolCall.rawInput : JSON.stringify(req.toolCall.rawInput, null, 2))
              : toolName
            const allowed = await approve({
              hostSessionId: sessionId,
              callId: req.toolCall?.toolCallId || `acp-perm-${Date.now()}`,
              tool: toolName,
              kind,
              detail: detail.slice(0, 2400),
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
        if (!text && !pending.length) throw Error('模型没有返回文本。')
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
