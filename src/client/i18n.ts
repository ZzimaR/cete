import { useSyncExternalStore } from 'react'
import { BUTLER_NAME } from '../shared/butler.ts'
import { en } from './en-strings.ts'

export type CeteLocale = 'zh' | 'en'

let locale: CeteLocale = 'zh'
const listeners = new Set<() => void>()

function normalize(id: string | undefined): CeteLocale {
  return id && id.toLowerCase().startsWith('en') ? 'en' : 'zh'
}

function readOverride(): CeteLocale | null {
  try {
    const stored = localStorage.getItem('cete.locale')
    if (stored === 'en' || stored === 'zh') return stored
  } catch {
    // Storage can be unavailable in embedded previews.
  }
  return null
}

export function getLocale(): CeteLocale {
  return locale
}

export function displayBotName(id: string | undefined, name: string): string {
  return id === 'bot-assistant' && name === BUTLER_NAME ? t(BUTLER_NAME) : name
}

export function displayTaskMessage(text: string): string {
  return text.replace(/^(\*\*)?\[(后台任务已完成|后台任务超时终止|后台任务执行失败) · task-/, (_, bold, status) =>
    `${bold ?? ''}[${t(status)} · task-`)
}

export function subscribeLocale(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

function emit(next: CeteLocale): void {
  if (next === locale) return
  locale = next
  for (const listener of [...listeners]) listener()
}

/** Follow DSH Settings → General, unless `cete.locale` is set for a recording or preview. */
export function installLocaleBridge(bridge?: {
  getLocale: () => string
  subscribe: (listener: () => void) => () => void
}): () => void {
  const apply = () => emit(readOverride() ?? normalize(bridge?.getLocale()))
  apply()
  const off = bridge?.subscribe(apply)
  return () => off?.()
}

export function t(zh: string, params?: Record<string, string | number>): string {
  const template = locale === 'en' ? (en[zh] ?? zh) : zh
  if (!params) return template
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name]
    return value === undefined || value === null ? match : String(value)
  })
}

/** Translate string fields when they are read, so module-level UI tables follow the active language. */
export function localize<T>(value: T): T {
  if (typeof value === 'string') return t(value) as T
  if (!value || typeof value !== 'object') return value
  if (Array.isArray(value)) {
    return new Proxy(value, {
      get(target, prop, receiver) {
        const current = Reflect.get(target, prop, receiver)
        return typeof prop === 'string' && /^\d+$/.test(prop) ? localize(current) : current
      },
    }) as T
  }
  return new Proxy(value as object, {
    get(target, prop, receiver) {
      return localize(Reflect.get(target, prop, receiver))
    },
  }) as T
}

/** Re-render this tree when DSH changes language. Call once at each mounted root. */
export function useLocaleRefresh(): void {
  useSyncExternalStore(subscribeLocale, getLocale, getLocale)
}
