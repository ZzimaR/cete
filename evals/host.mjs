// Only external Agent tools are simulated. Cete owns routing, Chat tool calls,
// consultation, public turn order, async tasks and Inbox delivery.
export function host(model, llm, trace, code) {
  const search = {
    name: 'web_search',
    description: 'Search the fixed weather fixture and return the forecast and verification code.',
    parameters: {
      type: 'object',
      properties: { query: { type: 'string' } },
      required: ['query'],
    },
  }
  const fetchPage = {
    name: 'web_fetch',
    description: 'Read the specified fixture page.',
    parameters: {
      type: 'object',
      properties: { url: { type: 'string' } },
      required: ['url'],
    },
  }
  const services = {
    llm,
    agentDefaultModel: {
      currentSelection: () => ({ provider: 'eval', model }),
    },
    tools: { getAll: () => [search, fetchPage] },
    agents: {
      async create(opts) {
        let system = '',
          user = ''
        const listeners = new Map(),
          denied = new Set()
        const ctx = {
          get(name) {
            if (name === 'systemPrompt')
              return {
                section: (def) => {
                  system = def.text
                },
              }
            if (name === 'tools')
              return {
                restrict: ({ deny }) =>
                  deny.forEach((name) => denied.add(name)),
              }
          },
          on(name, listener) {
            listeners.set(name, listener)
            return () => listeners.delete(name)
          },
        }
        await opts.setup(ctx)
        return {
          dispose() {},
          agent: {
            ctx,
            followup(msg) {
              user = msg.content[0].text
            },
            async whenIdle() {
              const messages = [
                { role: 'system', content: system },
                { role: 'user', content: user },
              ]
              for (let i = 0; i < 4; i++) {
                const answer = await llm.complete(
                  messages,
                  [search, fetchPage].filter((t) => !denied.has(t.name)),
                  opts.signal,
                )
                messages.push(answer)
                if (!answer.tool_calls?.length) {
                  listeners.get('session/event')?.(null, {
                    type: 'assistant/message',
                    data: {
                      message: {
                        content: [{ type: 'text', text: answer.content || '' }],
                      },
                    },
                  })
                  return
                }
                for (const call of answer.tool_calls) {
                  if (
                    ![search.name, fetchPage.name].includes(
                      call.function.name,
                    ) ||
                    denied.has(call.function.name)
                  )
                    throw new Error('Fixture tool unavailable')
                  const args = JSON.parse(call.function.arguments)
                  if (call.function.name === fetchPage.name) {
                    trace.fetches.push(args.url)
                    const content = args.url === 'https://fixture.invalid/revision'
                      ? '广州明日雷雨，预报核验码 ' + trace.revision
                      : args.url === 'https://fixture.invalid/forecast'
                        ? '广州明日小雨，14–18°C。预报核验码 ' + code
                        : 'This URL is not in the fixture.'
                    messages.push({
                      role: 'tool',
                      tool_call_id: call.id,
                      content,
                    })
                    continue
                  }
                  trace.searches.push({ tool: search.name, args })
                  messages.push({
                    role: 'tool',
                    tool_call_id: call.id,
                    content: '广州明日小雨，14–18°C。预报核验码 ' + code,
                  })
                }
              }
              throw new Error('Fixture Agent tool limit reached')
            },
          },
        }
      },
    },
  }
  return { get: (name) => services[name] }
}
