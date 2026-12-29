import { redactSecrets } from '@cete/contracts/secret-patterns.ts'
import type { MessageRecord } from '@cete/contracts/types.ts'

export interface ExportOptions {
  format: 'md' | 'json'
  reasoning: boolean
  tools: boolean
}

/** Allowlist content fields. Never serialize attachment paths, internal IDs or raw tool arguments. */
export function transcript(title: string, messages: MessageRecord[], options: ExportOptions) {
  const rows = messages.filter(m => !m.finishedCommand || options.tools).map(m => ({
    role: m.role,
    sender: redactSecrets(m.senderName || m.role),
    time: new Date(m.timestampMs).toISOString(),
    text: redactSecrets(m.text),
    reasoning: options.reasoning && m.reasoning ? redactSecrets(m.reasoning) : undefined,
    tools: options.tools ? m.steps?.map(step => ({
      name: redactSecrets(step.name), status: step.status, result: redactSecrets(step.resultPreview ?? ''),
    })) : undefined,
  }))
  const heading = redactSecrets(title)
  if (options.format === 'json') return JSON.stringify({ title: heading, messages: rows }, null, 2)
  return ['# ' + heading, ...rows.flatMap(row => [
    '## ' + row.sender + ' · ' + row.time, row.text,
    ...(row.reasoning ? ['> ' + row.reasoning.replaceAll('\n', '\n> ')] : []),
    ...(row.tools ?? []).map(tool => '### ' + tool.name + ' · ' + tool.status + '\n\n' + tool.result),
  ])].join('\n\n') + '\n'
}
