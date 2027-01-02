import { formatNotice, notice, type Notice } from '@cete/contracts/notice.ts'

export class ApiError extends Error {
  readonly notice?: Notice

  constructor(message: string, code?: string, context?: Notice) {
    super(message, { cause: code })
    this.notice = context
  }
}

function isNotice(value: unknown): value is Notice {
  if (!value || typeof value !== 'object' || Array.isArray(value) || !('key' in value) ||
    typeof value.key !== 'string' || !value.key) return false
  if (!('params' in value)) return true
  const params = value.params
  return !!params && typeof params === 'object' && !Array.isArray(params) && Object.values(params).every(param =>
    typeof param === 'string' || typeof param === 'number' || isNotice(param))
}

/** Retain structured API errors until their display surface chooses a language. */
export function retainError(error: unknown): Error | string {
  return error instanceof Error ? error : String(error)
}

export function apiError(status: number, body: unknown): ApiError {
  const response = body as { error?: unknown; code?: unknown; notice?: unknown } | null
  const message = typeof response?.error === 'string' ? response.error.trim() : ''
  const details = isNotice(response?.notice) ? response.notice : undefined
  const display = details ?? (message ? undefined : notice("Request failed (HTTP {status})", { status }))
  const code = typeof response?.code === 'string' ? response.code : undefined
  if (display) return new ApiError(message || formatNotice(display), code, display)
  return new ApiError(message, code)
}

export async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'same-origin',
    ...init,
    headers: {
      ...(init?.body && !(init.body instanceof FormData) ? { 'content-type': 'application/json' } : {}),
      ...(init?.headers || {}),
    },
  })
  const text = await res.text()
  let parsed: unknown = null
  try {
    parsed = text ? JSON.parse(text) : null
  } catch {
    const error = notice("Invalid response from {url} (HTTP {status})", { url, status: res.status })
    throw new ApiError(formatNotice(error), undefined, error)
  }
  if (!res.ok) throw apiError(res.status, parsed)
  return parsed as T
}
