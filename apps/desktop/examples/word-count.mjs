// A local MCP stdio example. Read text supplied by the caller, never user files.
import { createInterface } from 'node:readline'

const tool = {
  name: 'count_words', description: 'Count whitespace-separated words.',
  inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false },
}
let initialized = false
for await (const line of createInterface({ input: process.stdin })) {
  const { id, method, params } = JSON.parse(line)
  if (method === 'notifications/initialized') initialized = true
  if (id === undefined) continue
  let result
  if (method === 'initialize') {
    result = { protocolVersion: '2025-11-25', capabilities: { tools: {} }, serverInfo: { name: 'word-count', version: '1.0.0' } }
  } else if (initialized && method === 'tools/list') {
    result = { tools: [tool] }
  } else if (initialized && method === 'tools/call' && params?.name === tool.name && typeof params.arguments?.text === 'string') {
    const words = params.arguments.text.trim().split(/\s+/).filter(Boolean).length
    result = { content: [{ type: 'text', text: 'Words: ' + words }] }
  }
  console.log(JSON.stringify({ jsonrpc: '2.0', id, ...(result ? { result } : { error: { code: -32601, message: 'Unsupported method' } }) }))
}
