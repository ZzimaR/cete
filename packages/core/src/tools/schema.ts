import { types } from 'node:util'
import Ajv, { type ErrorObject, type ValidateFunction } from 'ajv'

type JsonScalar = string | number | boolean | null
export type JsonValue = JsonScalar | JsonValue[] | { [key: string]: JsonValue }

interface Annotations {
  description?: string
  title?: string
  default?: JsonValue
  examples?: JsonValue[]
}

type Scalar<Type extends string, Value extends JsonScalar> = { type: Type; enum?: readonly Value[]; const?: Value }

export type ValueSpec = Annotations & (
  | Scalar<'string', string>
  | Scalar<'integer' | 'number', number>
  | Scalar<'boolean', boolean>
  | Scalar<'null', null>
  | { type: 'array'; items?: ValueSpec }
  | { type: 'object'; properties?: ParameterSpec; additionalProperties: boolean }
  | { type: 'json' }
  | { oneOf: readonly [ValueSpec, ValueSpec, ...ValueSpec[]] }
)

export type ParameterSpec = Record<string, ValueSpec & { required?: true }>

type RequiredKeys<Spec> = { [Key in keyof Spec]: Spec[Key] extends { required: true } ? Key : never }[keyof Spec]
export type ToolArgs<Spec, Depth extends unknown[] = []> = { [Key in RequiredKeys<Spec>]: ToolValue<Spec[Key], Depth> }
  & { [Key in Exclude<keyof Spec, RequiredKeys<Spec>>]?: ToolValue<Spec[Key], Depth> }

type Literal<Spec, Fallback> = Spec extends { const: infer Value } ? Value
  : Spec extends { enum: readonly (infer Value)[] } ? Value : Fallback

export type ToolValue<Spec, Depth extends unknown[] = []> = Depth['length'] extends 12 ? JsonValue
  : Spec extends { type: 'string' } ? Literal<Spec, string>
  : Spec extends { type: 'number' | 'integer' } ? Literal<Spec, number>
  : Spec extends { type: 'boolean' } ? Literal<Spec, boolean>
  : Spec extends { type: 'null' } ? null
  : Spec extends { type: 'array' } ? (Spec extends { items: infer Item } ? ToolValue<Item, [unknown, ...Depth]>[] : JsonValue[])
  : Spec extends { type: 'object' } ? (
      (Spec extends { properties: infer Properties } ? ToolArgs<Properties, [unknown, ...Depth]> : unknown)
      & (Spec extends { additionalProperties: true } ? Record<string, JsonValue>
        : Spec extends { properties: unknown } ? unknown : Record<string, never>)
    )
  : Spec extends { oneOf: readonly (infer Branch)[] } ? ToolValue<Branch, [unknown, ...Depth]>
  : JsonValue

export interface JsonSchema extends Record<string, unknown>, Annotations {
  type?: 'object' | 'array' | 'string' | 'integer' | 'number' | 'boolean' | 'null'
  properties?: Record<string, JsonSchema>
  required?: string[]
  additionalProperties?: boolean
  items?: JsonSchema
  enum?: JsonScalar[]
  const?: JsonScalar
  oneOf?: JsonSchema[]
}

export function projectProperties(spec: ParameterSpec): Pick<JsonSchema, 'properties' | 'required'> {
  if (!schemaRecord(spec) || !plainContainer(spec, false)) throw new TypeError('Tool property schemas must be a plain object')
  const required: string[] = []
  const properties = Object.fromEntries(Object.entries(spec).map(([key, { required: isRequired, ...property }]) => {
    if (isRequired) required.push(key)
    return [key, projectSchema(property)]
  }))
  return required.length ? { properties, required } : { properties }
}

export function projectSchema(spec: ValueSpec): JsonSchema {
  if ('oneOf' in spec) {
    const { oneOf, ...annotations } = spec
    return { ...annotations, oneOf: oneOf.map(projectSchema) }
  }
  switch (spec.type) {
    case 'object': {
      const { properties, ...schema } = spec
      if (typeof schema.additionalProperties !== 'boolean') {
        throw new TypeError('Object tool schemas must explicitly declare additionalProperties as true or false')
      }
      return properties ? { ...schema, ...projectProperties(properties) } : schema
    }
    case 'array': {
      const { items, ...schema } = spec
      return items ? { ...schema, items: projectSchema(items) } : schema
    }
    case 'json': {
      const { type: _, ...annotations } = spec
      return annotations
    }
    default: {
      const { enum: allowed, ...schema } = spec
      const matchesType = (value: unknown) => schema.type === 'null' ? value === null
        : schema.type === 'integer' ? Number.isInteger(value) : typeof value === schema.type
      if (allowed !== undefined && (!Array.isArray(allowed) || !allowed.every(matchesType))) {
        throw new TypeError(`Tool schema enum entries must have type ${schema.type}`)
      }
      if (Object.hasOwn(schema, 'const') && !matchesType(schema.const)) {
        throw new TypeError(`Tool schema const must have type ${schema.type}`)
      }
      return allowed ? { ...schema, enum: [...allowed] } : schema
    }
  }
}

const compilerOptions = { addUsedSchema: false, allErrors: true, ownProperties: true, strict: true }
const compilationBatchSize = 32
let sharedCompiler = new Ajv(compilerOptions)
let remainingCompilations = compilationBatchSize
const validators = new Map<string, ValidateFunction>()

function compilerFor(key: string): Ajv {
  // Ajv can register resource identifiers even with addUsedSchema disabled.
  if (/"\$(id|anchor|dynamicAnchor)":/.test(key)) return new Ajv(compilerOptions)
  // Ajv retains generated values in its instance scope after removeSchema.
  if (remainingCompilations === 0) {
    sharedCompiler = new Ajv(compilerOptions)
    remainingCompilations = compilationBatchSize
  }
  remainingCompilations--
  return sharedCompiler
}

export function compileToolSchema(schema: Record<string, unknown>): ValidateFunction {
  if (!schemaRecord(schema) || !isJsonValue(schema)) throw new TypeError('Tool schemas must be lossless JSON objects')
  if (schema.$async === true) throw new Error('Tool schemas must validate synchronously')
  const key = JSON.stringify(schema)
  let validate = validators.get(key)
  if (!validate) {
    assertPropertyNames(schema)
    const compiler = compilerFor(key)
    try {
      validate = compiler.compile(schema)
    } finally {
      compiler.removeSchema(schema)
    }
    // Room tool schemas may contain member-specific enums. Keep the shared cache bounded.
    if (validators.size === 128) validators.delete(validators.keys().next().value!)
  }
  validators.delete(key)
  validators.set(key, validate)
  return validate
}

function schemaRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) && !types.isProxy(value)
}

const schemaMaps = ['properties', 'patternProperties', 'definitions', '$defs', 'dependencies']
const nestedSchemas = ['items', 'additionalItems', 'additionalProperties', 'contains', 'propertyNames',
  'allOf', 'anyOf', 'oneOf', 'not', 'if', 'then', 'else']

function assertPropertyNames(schema: Record<string, unknown>): void {
  const pending: unknown[] = [schema]
  const visited = new Set<object>()
  while (pending.length) {
    const current = pending.pop()
    if (!schemaRecord(current) || visited.has(current)) continue
    visited.add(current)
    for (const key of schemaMaps) {
      const children = current[key]
      if (!schemaRecord(children)) continue
      // Ajv skips this key in its property and dependency rules.
      if (Object.hasOwn(children, '__proto__')) throw new TypeError(`Tool schema ${key} cannot declare __proto__`)
      for (const child of Object.values(children)) pending.push(child)
    }
    for (const key of nestedSchemas) {
      const children = current[key]
      if (Array.isArray(children)) {
        for (const child of children) pending.push(child)
      } else if (schemaRecord(children)) {
        pending.push(children)
      }
    }
  }
}

function plainContainer(value: object, array: boolean): boolean {
  const prototype = Object.getPrototypeOf(value)
  if (prototype === null) return !array
  if (types.isProxy(prototype)) return false
  const ctor = Object.getOwnPropertyDescriptor(prototype, 'constructor')?.value
  const expected = array ? Array : Object
  return typeof ctor === 'function' && ctor.prototype === prototype
    && Function.prototype.toString.call(ctor) === Function.prototype.toString.call(expected)
}

function isJsonValue(value: unknown): boolean {
  const active = new Set<object>()
  const checked = new Set<object>()
  const pending: ({ value: unknown } | { done: object })[] = [{ value }]
  for (let entry = pending.pop(); entry; entry = pending.pop()) {
    if ('done' in entry) {
      active.delete(entry.done)
      checked.add(entry.done)
      continue
    }
    const current = entry.value
    if (current === null || typeof current === 'string' || typeof current === 'boolean') continue
    if (typeof current === 'number' && Number.isFinite(current) && !Object.is(current, -0)) continue
    if (typeof current !== 'object' || types.isProxy(current) || active.has(current)) return false
    if (checked.has(current)) continue

    const array = Array.isArray(current)
    if (!plainContainer(current, array)) return false
    const keys = Reflect.ownKeys(current)
    if (array && keys.length !== current.length + 1) return false
    active.add(current)
    pending.push({ done: current })
    for (const key of keys) {
      if (typeof key !== 'string') return false
      if (array && key === 'length') continue
      if (array && (!/^(0|[1-9]\d*)$/.test(key) || Number(key) >= current.length)) return false
      const property = Object.getOwnPropertyDescriptor(current, key)
      if (property?.enumerable !== true || !('value' in property)) return false
      pending.push({ value: property.value })
    }
  }
  return true
}

function violation(error: ErrorObject, value: unknown, root: string): string {
  let child = value
  let path = root === 'arguments' ? '' : root
  for (const segment of error.instancePath.split('/').slice(1)) {
    const key = segment.replaceAll('~1', '/').replaceAll('~0', '~')
    path = Array.isArray(child) ? `${path}[${key}]` : (path ? `${path}.${key}` : key)
    child = (child as Record<string, unknown>)[key]
  }
  const property = (key: string) => JSON.stringify(path ? `${path}.${key}` : key)
  const label = JSON.stringify(path || root)
  switch (error.keyword) {
    case 'required': return `missing required property ${property(error.params.missingProperty)}`
    case 'additionalProperties': return `${label} contains an undeclared property (additionalProperties: false)`
    case 'type': {
      const type = String(error.params.type)
      const article = /^[aeiou]/.test(type) ? 'an' : 'a'
      return `${label} must be ${type === 'null' ? type : `${article} ${type}`}`
    }
    case 'enum': return `${label} must be one of ${JSON.stringify(error.params.allowedValues)}`
    case 'const': return `${label} must be ${JSON.stringify(error.params.allowedValue)}`
    default: return `${label} ${error.message ?? 'does not satisfy the schema'}`
  }
}

export function schemaViolations(validate: ValidateFunction, value: unknown, root: string): string[] {
  // JSON Schema validates data after parsing. Direct tool calls must meet that same data boundary.
  try {
    if (!isJsonValue(value)) return [`"${root}" must be a lossless JSON value`]
  } catch {
    return [`"${root}" must be a lossless JSON value`]
  }
  return validate(value) ? [] : (validate.errors ?? []).map(error => violation(error, value, root))
}
