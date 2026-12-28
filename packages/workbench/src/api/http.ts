import { t } from '../i18n/index.ts'

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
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
    throw new Error(`Invalid response from ${url} (HTTP ${res.status})`)
  }
  if (!res.ok) {
    const errObj = parsed as { error?: string; code?: string } | null
    throw new Error((errObj?.error && t(errObj.error)) || `Request failed (HTTP ${res.status})`, { cause: errObj?.code })
  }
  return parsed as T
}
