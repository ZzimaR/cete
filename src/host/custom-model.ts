import { CeteError } from './errors.ts'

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

export interface CustomModelTestInput {
  baseUrl?: string
  apiKey?: string
  apiKeyEnv?: string
  savedBaseUrl?: string
  savedApiKey?: string
  model?: string
  signal?: AbortSignal
}

export interface CustomModelTestResult {
  status: 'listed' | 'unlisted' | 'unsupported'
  models?: string[]
}

const VALID_CUSTOM_MODEL_RE = /^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,127}$/

/** Probe an OpenAI-compatible /models endpoint without leaking credentials or following redirects. */
export async function testCustomModelEndpoint(input: CustomModelTestInput): Promise<CustomModelTestResult> {
  const endpoint = customModelEndpoint(input.baseUrl)
  if (!endpoint) throw new CeteError('请输入有效的 http(s) Base URL。', 'CETE_INVALID_ARGS')
  const modelsUrl = endpoint.replace(/\/chat\/completions$/, '/models')
  let key = (input.apiKey ?? '').trim()
  if (!key && input.apiKeyEnv?.trim()) {
    key = customModelEnvironmentKey(input.apiKeyEnv.trim(), endpoint)
  }
  if (!key && input.savedApiKey && customModelEndpoint(input.savedBaseUrl) === endpoint) {
    key = input.savedApiKey
  }
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (key) headers.Authorization = `Bearer ${key}`
  const timeoutSignal = AbortSignal.timeout(15_000)
  const signal = input.signal ? AbortSignal.any([input.signal, timeoutSignal]) : timeoutSignal
  const res = await fetch(modelsUrl, { headers, redirect: 'error', signal })
  if (res.status === 404 || res.status === 405) return { status: 'unsupported' }
  if (res.status === 401 || res.status === 403) {
    throw new CeteError('API Key 无效或无权访问，请检查配置。', 'CETE_INVALID_ARGS')
  }
  if (!res.ok) {
    throw new CeteError(`连接失败（HTTP ${res.status}）。`, 'CETE_RUN_FAILED')
  }
  const json = await res.json() as { data?: Array<{ id?: unknown }> }
  if (!Array.isArray(json?.data)) {
    throw new CeteError('接口返回的模型列表格式无效。', 'CETE_RUN_FAILED')
  }
  const ids = json.data
    .map(entry => entry?.id)
    .filter((value): value is string =>
      typeof value === 'string' && VALID_CUSTOM_MODEL_RE.test(value) && !value.includes('..') && (!key || !value.includes(key)))
  const models = [...new Set(ids)].slice(0, 500).sort()
  const model = (input.model ?? '').trim()
  return { status: model && models.includes(model) ? 'listed' : 'unlisted', models }
}
