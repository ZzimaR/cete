// Compare the exact endpoint that will receive the Authorization header.
export function customModelEndpoint(baseUrl?: string): string | undefined {
  if (!baseUrl?.trim()) return undefined
  try {
    const url = new URL(baseUrl.trim())
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.hash) return undefined
    url.pathname = url.pathname.replace(/\/+$/, '')
    if (!url.pathname.endsWith('/chat/completions')) {
      url.pathname += '/chat/completions'
    }
    return url.href
  } catch {
    return undefined
  }
}

// This allowlist comes from the host's launch environment and cannot be set through a bot.
export function customModelEnvironmentKey(name: string, endpoint: string): string {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) || name === 'CETE_MODEL_ENV_BINDINGS') return ''
  try {
    const bindings: unknown = JSON.parse(process.env.CETE_MODEL_ENV_BINDINGS || '{}')
    if (!bindings || typeof bindings !== 'object' || !Object.hasOwn(bindings, name)) return ''
    const bound = (bindings as Record<string, unknown>)[name]
    if (typeof bound !== 'string' || customModelEndpoint(bound) !== endpoint) return ''
    return (process.env[name] || '').trim()
  } catch {
    return ''
  }
}
