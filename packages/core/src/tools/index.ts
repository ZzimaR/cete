import {
  compileToolSchema, projectProperties, projectSchema, schemaViolations,
  type JsonSchema, type JsonValue, type ParameterSpec, type ToolArgs, type ToolValue, type ValueSpec,
} from './schema.ts'

export type { JsonValue } from './schema.ts'

/** Chat advertises closed objects. Existing agent tools accept extra top-level fields. */
export function toolParameters(spec: ParameterSpec, closed = false): JsonSchema {
  return { type: 'object', ...projectProperties(spec), ...(closed && { additionalProperties: false }) }
}

export interface ToolSchema {
  name: string
  description: string
  parameters: Record<string, unknown>
  deferLoading?: true
}

export interface ToolRunContext {
  readonly name: string
  readonly callId: string
  readonly arguments: unknown
  readonly signal: AbortSignal
  readonly agent?: { readonly id: string; readonly ctx?: unknown; readonly session?: unknown }
}

export interface ToolText {
  type: 'text'
  text: string
}

export interface ToolDefinition extends ToolSchema {
  readonly output: {
    readonly schema: JsonSchema
    render(args: unknown, value: JsonValue): ToolText[]
    presentationMeta?(args: unknown, value: JsonValue): JsonValue
  }
  timeoutMs?: number
  execute(args: unknown, context: ToolRunContext): Promise<JsonValue>
  isConcurrencySafe?(args: unknown): boolean
}

type DefineToolOptions<Parameters extends ParameterSpec, Output extends ValueSpec> = Pick<ToolDefinition,
  'name' | 'description' | 'timeoutMs' | 'deferLoading'> & {
  parameters: Parameters
  output: {
    schema: Output
    render(args: ToolArgs<Parameters>, value: ToolValue<NoInfer<Output>>): ToolText[]
    presentationMeta?(args: ToolArgs<Parameters>, value: ToolValue<NoInfer<Output>>): JsonValue
  }
  execute(args: ToolArgs<Parameters>, context: ToolRunContext): Promise<ToolValue<NoInfer<Output>>>
  isConcurrencySafe?(args: ToolArgs<Parameters>): boolean
}

export class ToolArgsError extends Error {
  readonly code = 'INVALID_ARGS'
  readonly violations: string[]

  constructor(violations: string[]) {
    super(`invalid arguments: ${violations.join('; ')}`)
    this.name = 'ToolArgsError'
    this.violations = violations
  }
}

export class ToolOutputError extends Error {
  readonly code = 'INVALID_TOOL_OUTPUT'
  readonly violations: string[]

  constructor(toolName: string, violations: string[]) {
    super(`tool "${toolName}" returned invalid output: ${violations.join('; ')}`)
    this.name = 'ToolOutputError'
    this.violations = violations
  }
}

export function validateToolArguments(schema: Record<string, unknown>, args: unknown): asserts args is Record<string, unknown> {
  const violations = schemaViolations(compileToolSchema(schema), args, 'arguments')
  if (violations.length) throw new ToolArgsError(violations)
  if (!args || typeof args !== 'object' || Array.isArray(args)) throw new ToolArgsError(['"arguments" must be an object'])
}

export function validateToolOutput(toolName: string, schema: Record<string, unknown>, value: unknown): asserts value is JsonValue {
  const violations = schemaViolations(compileToolSchema(schema), value, 'value')
  if (violations.length) throw new ToolOutputError(toolName, violations)
}

export function defineTool<const Parameters extends ParameterSpec, const Output extends ValueSpec>(
  options: DefineToolOptions<Parameters, Output>,
): ToolDefinition {
  const { name, description, timeoutMs, deferLoading, execute, isConcurrencySafe } = options
  if (timeoutMs !== undefined && (!Number.isFinite(timeoutMs) || timeoutMs <= 0)) {
    throw new Error(`defineTool(${name}): timeoutMs must be a positive finite number`)
  }

  // Parameter maps are open at the top level. Nested objects declare their own policy.
  const parameters = toolParameters(options.parameters)
  const schema = projectSchema(options.output.schema)
  const validateArgs = compileToolSchema(parameters)
  compileToolSchema(schema)
  const { render, presentationMeta } = options.output

  return {
    name, description, parameters,
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
    ...(deferLoading === true ? { deferLoading } : {}),
    output: {
      schema,
      render: (args, value) => render(args as ToolArgs<Parameters>, value as ToolValue<Output>),
      ...(presentationMeta && {
        presentationMeta: (args: unknown, value: JsonValue) => presentationMeta(args as ToolArgs<Parameters>, value as ToolValue<Output>),
      }),
    },
    async execute(args, context) {
      const violations = schemaViolations(validateArgs, args, 'arguments')
      if (violations.length) throw new ToolArgsError(violations)
      return execute(args as ToolArgs<Parameters>, context) as Promise<JsonValue>
    },
    ...(isConcurrencySafe && {
      isConcurrencySafe: (args: unknown) => schemaViolations(validateArgs, args, 'arguments').length === 0
        && isConcurrencySafe(args as ToolArgs<Parameters>),
    }),
  }
}
