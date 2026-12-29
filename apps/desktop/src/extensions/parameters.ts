import { compileToolSchema } from '@cete/core/tools/schema.ts'

type Schema = Record<string, unknown>
const record = (v: unknown): v is Schema => typeof v === 'object' && v !== null && !Array.isArray(v)
const kept = new Set(['type', 'title', 'description', 'default', 'examples', 'enum', 'const', 'minimum', 'maximum',
  'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf', 'minLength', 'maxLength', 'minItems', 'maxItems'])
const lists = ['anyOf', 'oneOf', 'allOf']

function own(map: unknown, name: string) {
  return record(map) && Object.hasOwn(map, name) ? map[name] : undefined
}

/**
 * Keep the part of a schema that every provider understands and that is cheap to check here. The service itself still
 * applies all of its rules. A pattern from outside is never run, only shown to the model.
 */
function simplify(raw: unknown, root: Schema, depth = 0): Schema {
  if (!record(raw) || depth > 12) return {}
  if (typeof raw.$ref === 'string') {
    const [, group, name] = /^#\/(\$defs|definitions)\/([^/]+)$/.exec(raw.$ref) ?? []
    return group && name ? simplify(own(root[group], name), root, depth + 1) : {}
  }
  if (Array.isArray(raw.type)) {
    const { type, description, ...rest } = raw
    return { ...(description !== undefined && { description }), anyOf: (type as unknown[]).map(one => simplify(
      one === 'null' ? { type: one } : { ...rest, type: one }, root, depth + 1)) }
  }
  const schema: Schema = {}
  const notes: string[] = []
  for (const [key, value] of Object.entries(raw)) {
    if (kept.has(key)) schema[key] = value
    else if ((key === 'pattern' || key === 'format') && typeof value === 'string' && value.length <= 200) notes.push(key + ': ' + value)
    else if (lists.includes(key) && Array.isArray(value)) schema[key] = value.map(item => simplify(item, root, depth + 1))
    else if (key === 'items' && record(value)) schema.items = simplify(value, root, depth + 1)
    else if (key === 'additionalProperties') schema[key] = typeof value === 'boolean' ? value : simplify(value, root, depth + 1)
    else if (key === 'properties' && record(value)) {
      schema.properties = Object.fromEntries(Object.entries(value).map(([name, item]) => {
        if (['__proto__', 'constructor', 'prototype'].includes(name)) throw Error('Unsafe schema')
        return [name, simplify(item, root, depth + 1)]
      }))
    } else if (key === 'required' && Array.isArray(value)) {
      schema.required = value.filter(name => typeof name === 'string' && own(raw.properties, name) !== undefined)
    }
  }
  if (notes.length) schema.description = [schema.description, notes.join('; ')].filter(Boolean).join(' · ')
  return schema
}

function compiles(schema: Schema) {
  try { compileToolSchema(schema); return true } catch { return false }
}

/** The parameters of an outside tool. A property that cannot be checked accepts any value and leaves the check to the service. */
export function toolParameters(raw: Schema): Schema {
  if (raw.type !== 'object') throw Error('Unsafe schema')
  const { properties = {}, required } = simplify(raw, raw) as { properties?: Record<string, Schema>; required?: string[] }
  const wrap = (map: Record<string, Schema>) => ({ type: 'object', properties: map, additionalProperties: false })
  const checked = Object.fromEntries(Object.entries(properties).map(([name, schema]) => [name,
    compiles(wrap({ [name]: schema })) ? schema : typeof schema.description === 'string' ? { description: schema.description } : {}]))
  const parameters = { ...wrap(checked), ...(required?.length && { required }) }
  compileToolSchema(parameters)
  return parameters
}
