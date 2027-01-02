import { validateToolArguments, validateToolOutput } from '../tools/index.ts'
import type { Call } from './model.ts'
import type { LocalToolExecution, LocalTool } from '../tools/registry.ts'

export type ToolMiddleware = (exec: LocalToolExecution, next: () => Promise<unknown>) => Promise<unknown>

function toolArguments(raw: string, schema: LocalTool['parameters']): Record<string, unknown> {
  try {
    const args: unknown = JSON.parse(raw || '{}')
    validateToolArguments(schema, args)
    return args
  } catch {
    throw Error("The tool's arguments are invalid.")
  }
}

export async function executeTool(
  tool: LocalTool,
  call: Call,
  sessionId: string,
  parent: AbortSignal,
  rules: readonly ToolMiddleware[],
  assertAuthorized: () => void,
): Promise<string> {
  parent.throwIfAborted()
  assertAuthorized()
  const args = toolArguments(call.arguments, tool.parameters)
  const deadline = tool.timeoutMs === undefined ? undefined : new AbortController()
  const signal = deadline ? AbortSignal.any([parent, deadline.signal]) : parent
  const timer = deadline && setTimeout(() => {
    deadline.abort(new DOMException('Tool execution timed out.', 'TimeoutError'))
  }, tool.timeoutMs)
  const exec = Object.freeze({
    name: call.name, callId: call.id, arguments: args, signal, agent: Object.freeze({ id: sessionId }),
    assertAuthorized: () => {
      signal.throwIfAborted()
      assertAuthorized()
    },
  })

  async function run(index: number): Promise<unknown> {
    signal.throwIfAborted()
    const rule = rules[index]
    if (!rule) {
      exec.assertAuthorized()
      // Middleware may update argument fields. Check the values sent to the tool.
      validateToolArguments(tool.parameters, args)
      return tool.execute(args, exec)
    }

    let canContinue = true
    let settled: Promise<unknown> | undefined
    try {
      return await rule(exec, () => {
        if (!canContinue) return Promise.reject(Error('Tool middleware may continue only once during execution.'))
        canContinue = false
        const downstream = run(index + 1)
        settled = downstream.catch(() => {})
        return downstream
      })
    } finally {
      canContinue = false
      // Let started work finish before the turn handles another tool call.
      await settled
    }
  }

  try {
    // Ask the user before a rule takes a lock, so nobody else waits for the answer.
    await tool.authorize?.(args, exec)
    const result = await run(0)
    signal.throwIfAborted()
    if (tool.output?.schema) validateToolOutput(exec.name, tool.output.schema, result)
    return tool.output ? tool.output.render(args, result).map(block => block.text).join('\n') : String(result)
  } catch (error) {
    signal.throwIfAborted()
    throw error
  } finally {
    clearTimeout(timer)
  }
}
