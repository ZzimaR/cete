import assert from 'node:assert/strict'
import test from 'node:test'
import {
  defineTool, ToolArgsError, ToolOutputError, validateToolArguments, validateToolOutput,
  type ToolRunContext,
} from '@cete/core/tools'

const signal = new AbortController().signal
const context: ToolRunContext = {
  name: 'probe', callId: 'probe-call', agent: { id: 'test-session' }, arguments: {}, signal,
}

test('tool definitions preserve schema, output and execution metadata', async () => {
  const tool = defineTool({
    name: 'probe', description: 'Test tool', timeoutMs: 12_000, deferLoading: true,
    parameters: {
      target: { type: 'string', required: true, description: 'Target id' },
      action: { type: 'string', enum: ['read', 'write'], default: 'read' },
      filters: { type: 'array', items: {
        type: 'object', additionalProperties: false, properties: { limit: { type: 'integer', required: true } },
      } },
    },
    isConcurrencySafe: args => args.action === 'read',
    output: {
      schema: {
        type: 'object', additionalProperties: false,
        properties: { summary: { type: 'string', required: true } },
      },
      render: (_args, value) => [{ type: 'text', text: value.summary }],
      presentationMeta: (args, value) => ({ target: args.target, text: value.summary }),
    },
    async execute(args, run) {
      assert.equal(run, context)
      const target: string = args.target
      const limit: number | undefined = args.filters?.[0]?.limit
      const action: 'read' | 'write' | undefined = args.action
      return { summary: `${target}:${limit}:${action}` }
    },
  })

  assert.deepEqual(tool.parameters, {
    type: 'object',
    properties: {
      target: { type: 'string', description: 'Target id' },
      action: { type: 'string', enum: ['read', 'write'], default: 'read' },
      filters: { type: 'array', items: {
        type: 'object', additionalProperties: false, properties: { limit: { type: 'integer' } }, required: ['limit'],
      } },
    },
    required: ['target'],
  })
  assert.deepEqual(tool.output.schema, {
    type: 'object', additionalProperties: false, properties: { summary: { type: 'string' } }, required: ['summary'],
  })
  assert.equal(tool.timeoutMs, 12_000)
  assert.equal(tool.deferLoading, true)
  assert.equal(tool.isConcurrencySafe?.({ target: 'a', action: 'read', legacyExtra: true }), true)
  assert.equal(tool.isConcurrencySafe?.({ action: 'read' }), false)
  assert.equal(tool.isConcurrencySafe?.({ target: 'a', action: 'write' }), false)

  const args = { target: 'a', filters: [{ limit: 3 }], legacyExtra: ['kept'] }
  const result = await tool.execute(args, context)
  validateToolOutput(tool.name, tool.output.schema, result)
  assert.deepEqual(tool.output.render(args, result), [{ type: 'text', text: 'a:3:undefined' }])
  assert.deepEqual(tool.output.presentationMeta?.(args, result), { target: 'a', text: 'a:3:undefined' })
  assert.deepEqual(args.legacyExtra, ['kept'])
})

test('schema violations reject calls before execution and do not echo supplied values', async () => {
  let runs = 0
  const tool = defineTool({
    name: 'probe', description: '',
    parameters: {
      required: { type: 'string', required: true },
      tags: { type: 'array', items: { type: 'string' } },
      count: { type: 'integer' },
      action: { type: 'string', enum: ['read', 'write'] },
    },
    output: { schema: { type: 'integer' }, render: () => [] },
    async execute() { return ++runs },
  })

  const badArgs = [
    undefined, [], {}, { required: 2 }, { required: 'a', tags: ['allowed', 5] },
    { required: 'a', count: '100' }, { required: 'a', count: -0 },
    { required: 'a', extra: Infinity }, { required: 'a', action: 'secret-value' },
  ]
  for (const args of badArgs) {
    await assert.rejects(tool.execute(args, context), error => {
      assert(error instanceof ToolArgsError)
      assert.equal(error.code, 'INVALID_ARGS')
      assert.doesNotMatch(error.message, /secret-value/)
      return true
    })
  }
  assert.equal(runs, 0)
  assert.equal(await tool.execute({ required: 'a', tags: ['valid'], extra: true }, context), 1)
})

test('raw workspace parameters are closed and tool outputs must match their declared value schema', () => {
  const workspace = {
    type: 'object', properties: { file_path: { type: 'string' } },
    additionalProperties: false, required: ['file_path'],
  }
  assert.doesNotThrow(() => validateToolArguments(workspace, { file_path: 'notes.md' }))
  assert.throws(() => validateToolArguments(workspace, { file_path: 'notes.md', extra: 2 }), ToolArgsError)
  assert.throws(() => validateToolArguments(workspace, { file_path: false }), ToolArgsError)
  assert.throws(() => validateToolArguments(workspace, Object.create({ file_path: 'notes.md' })), ToolArgsError)

  const output = { type: 'object', properties: { detail: { type: 'string' } }, additionalProperties: false }
  assert.doesNotThrow(() => validateToolOutput('probe', output, { detail: 'finished' }))
  assert.throws(() => validateToolOutput('probe', output, { detail: [] }), { code: 'INVALID_TOOL_OUTPUT' })
  assert.throws(() => validateToolOutput('probe', output, { extra: 3 }), ToolOutputError)
  assert.throws(() => validateToolOutput('probe', output, { detail: undefined }), ToolOutputError)
})

test('tool definitions reject names the validator would silently skip', () => {
  const properties = { ['__proto__']: { type: 'string' as const } }
  assert.throws(() => defineTool({
    name: 'probe', description: '',
    parameters: { nested: { type: 'object', additionalProperties: false, properties } },
    output: { schema: { type: 'null' }, render: () => [] },
    async execute() { return null },
  }), /properties cannot declare __proto__/)

  const items = { type: 'object', properties }
  const raw = { type: 'object', properties: { rows: { type: 'array', items } } }
  assert.throws(() => validateToolArguments(raw, {}), /properties cannot declare __proto__/)
  assert.throws(() => validateToolOutput('probe', { type: 'array', items }, []), /properties cannot declare __proto__/)
  assert.doesNotThrow(() => validateToolArguments({ type: 'object' }, { ['__proto__']: 5 }))
})

test('tool definitions reject ill-formed author schemas before any execution', () => {
  const options = {
    name: 'probe', description: '',
    output: { schema: { type: 'null' as const }, render: () => [] },
    async execute() { return null },
  }
  assert.throws(() => defineTool({
    ...options,
    parameters: { nested: { type: 'object', additionalProperties: undefined as unknown as boolean } },
  }), /explicitly declare additionalProperties/)
  assert.throws(() => defineTool({
    ...options,
    parameters: { category: { type: 'string', enum: [2] as unknown as string[] } },
  }), /enum entries must have type string/)
})
