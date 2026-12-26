import type { Block, Message } from './deepseek.ts'

/**
 * Only the desktop build aliases the provider SDK to these message constructors.
 * The plugin still uses DSH's own message identities and error base.
 */
export class HarnessError extends Error {
  readonly code: string
  constructor(message: string, code: string, options?: ErrorOptions) {
    super(message, options)
    this.code = code
  }
}

export function ReasoningEffortId(effort: string) { return effort }
export function createUserMessage({ content }: { content: Block[] }): Message {
  return { role: 'user', content }
}
export function createAssistantMessage({ content }: { content: Block[] }): Message {
  return { role: 'assistant', content }
}
export function createToolResultMessage({ callId, content }: { callId: string; content: Block[] }): Message {
  return { role: 'tool', toolCallId: callId, content }
}
