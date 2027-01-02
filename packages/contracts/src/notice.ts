/** A host-authored template. Strings in params are data, never translation keys. */
export interface Notice {
  key: string
  params?: Record<string, string | number | Notice>
}

export function notice(key: string, params?: Notice['params']): Notice {
  return params ? { key, params } : { key }
}

export function formatNotice(message: Notice, translate = (key: string) => key): string {
  const { key, params } = message
  const template = translate(key)
  if (!params) return template
  return template.replace(/\{(\w+)\}/g, (token, name: string) => {
    if (!Object.hasOwn(params, name)) return token
    const value = params[name]
    return value && typeof value === 'object' ? formatNotice(value, translate) : String(value)
  })
}
