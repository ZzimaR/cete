import { resolve } from 'node:path'

// The model and the tool body are scripted. The Cete agent setup,
// dispatch wrapper, event stream, task executor, store and SQLite are production code.
export function createDeliveryHost(api, directory, execute) {
  const store = new api.CeteStore(directory, { seedDefaults: false })
  const services = {
    agentDefaultModel: { currentSelection: () => ({ provider: 'fixture', model: 'delivery' }) },
    llm: { listProviders: () => [{ id: 'fixture' }], listModels: async () => [{ id: 'delivery', provider: 'fixture' }] },
    tools: { getAll: () => [] },
    agents: {
      async create(options) {
        const listeners = new Map()
        const registered = new Map()
        const denied = new Set()
        const cwd = options.meta.cwd
        let system = ''
        const ctx = {
          on(event, fn) {
            const previous = listeners.get(event)
            listeners.set(event, previous && event === 'tools/execute'
              ? (exec, next) => previous(exec, () => fn(exec, next)) : fn)
            return () => listeners.delete(event)
          },
          get(name) {
            if (name === 'tools') return {
              register(def) { registered.set(def.name, def); return () => registered.delete(def.name) },
              restrict({ deny }) { for (const name of deny) denied.add(name) },
            }
            if (name === 'systemPrompt') return {
              section(def) { system = def.text; return () => {} },
            }
            if (name === 'fs') return { resolve: path => ({ targetKey: resolve(cwd, path), displayPath: resolve(cwd, path) }) }
          },
        }
        await options.setup(ctx)
        let prompt = ''
        let call = 0
        const emit = (type, data) => listeners.get('session/event')(null, { type, data })
        const agent = {
          ctx, session: { id: options.sessionId }, cancel() {},
          followup(message) { prompt += message.content[0].text },
          async whenIdle() {
            const signal = options.signal
            const progress = text => listeners.get('agent/assistant-stream')({ frame: { type: 'chunk', chunk: { type: 'text-delta', text } } })
            async function tool(name, args, body) {
              const callId = String(++call)
              emit('tool/call', { name, callId, arguments: args })
              const around = listeners.get('tools/execute')
              try {
                const result = around ? await around({ name, arguments: args, signal, agent, callId }, body) : await body()
                emit('tool/result', { message: { toolCallId: callId, content: 'ok' } })
                return result
              } catch (error) {
                emit('tool/result', { message: { toolCallId: callId, isError: true, content: error.message }, error: { code: error.code } })
                throw error
              }
            }
            const finish = kind => listeners.get('agent/assistant-stream')({ frame: { type: 'chunk', chunk: { type: 'finish', reason: { kind } } } })
            const requestApproval = (details, next) => listeners.get('approval/request')(details, next)
            const result = await execute({ cwd, system, prompt, signal, progress, tool, finish, emit, registered, denied, requestApproval })
            emit('assistant/message', { message: { content: [{ type: 'text', text: result }] } })
          },
        }
        return { agent, dispose() {} }
      },
    },
  }
  const runtime = new api.CeteRuntime({ get: name => services[name] }, store, { backgroundModelMode: 'off', enableAgentMode: true })
  return { runtime, store }
}
