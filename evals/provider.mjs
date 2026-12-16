// Translate DSH message blocks to DeepSeek's chat-completions API.
const contentText = (m) =>
  m.content
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('\n')
function wire(m) {
  const message = { role: m.role, content: contentText(m) }
  if (m.role === 'tool') message.tool_call_id = m.toolCallId ?? m.source?.callId
  const calls = m.content.filter((b) => b.type === 'tool-call')
  if (calls.length)
    message.tool_calls = calls.map((b) => ({
      id: b.id,
      type: 'function',
      function: { name: b.name, arguments: b.arguments },
    }))
  return message
}

export function provider(model, trace, apiKey) {
  async function complete(messages, tools, signal, maxTokens = 900) {
    const response = await fetch('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      redirect: 'error',
      headers: {
        Authorization: 'Bearer ' + apiKey,
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.any([
        AbortSignal.timeout(45000),
        ...(signal ? [signal] : []),
      ]),
      body: JSON.stringify({
        model,
        messages,
        temperature: 0,
        max_tokens: maxTokens,
        thinking: { type: 'disabled' },
        ...(tools.length
          ? {
              tools: tools.map((t) => ({
                type: 'function',
                function: {
                  name: t.name,
                  description: t.description,
                  parameters: t.parameters,
                },
              })),
            }
          : {}),
      }),
    })
    if (!response.ok) throw new Error('DeepSeek HTTP ' + response.status)
    const result = await response.json()
    const choice = result.choices[0]
    trace.calls.push({
      model: result.model,
      tokens: result.usage?.total_tokens,
      finish: choice.finish_reason,
      ...(messages[0]?.content?.includes('silent message router')
        ? { routerOutput: choice.message.content }
        : {}),
    })
    if (choice.finish_reason !== 'stop' && choice.finish_reason !== 'tool_calls') {
      throw new Error('Incomplete model response: ' + choice.finish_reason)
    }
    return choice.message
  }
  return {
    complete,
    listProviders: () => [{ id: 'eval', name: 'DeepSeek' }],
    listModels: async () => [{ provider: 'eval', id: model, name: model }],
    async *stream(opts) {
      const m = await complete(
        [
          { role: 'system', content: opts.system || '' },
          ...opts.messages.map(wire),
        ],
        opts.tools || [],
        opts.signal,
        opts.maxTokens,
      )
      if (m.content) yield { type: 'text-delta', index: 0, text: m.content }
      for (const [index, t] of (m.tool_calls || []).entries())
        yield {
          type: 'block-end',
          index,
          block: { type: 'tool-call', id: t.id, ...t.function },
        }
      yield {
        type: 'finish',
        reason: { kind: m.tool_calls?.length ? 'tool-calls' : 'stop' },
      }
    },
  }
}
