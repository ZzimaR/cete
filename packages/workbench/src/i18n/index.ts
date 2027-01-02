import { BUTLER_ID, BUTLER_NAME, BUTLER_DESCRIPTION, LEGACY_BUTLER_DESCRIPTION } from '@cete/contracts/butler.ts'
import { languageOf, type Language } from '@cete/contracts/language.ts'
import { starters } from '@cete/contracts/starters.ts'
import type { CollabTaskRecord, TaskDecision } from '@cete/contracts/types.ts'
import { useSyncExternalStore } from 'react'
import { zh } from './zh-strings.ts'
import { enContracts } from './en-contracts.ts'
import { formatNotice, type Notice } from '@cete/contracts/notice.ts'
import { enHost } from './en-host.ts'

/** A chosen language, or `system` to follow the computer. */
export type LanguageChoice = Language | 'system'

let locale: Language = 'zh'
const listeners = new Set<() => void>()

export function getLanguageChoice(): LanguageChoice {
  try {
    const stored = localStorage.getItem('cete.locale')
    if (stored === 'en' || stored === 'zh') return stored
  } catch {
    // Storage can be unavailable in embedded previews.
  }
  return 'system'
}

export function getLocale(): Language {
  return locale
}

const starterDescriptions: Record<string, string[]> = {
  [BUTLER_ID]: [BUTLER_DESCRIPTION, LEGACY_BUTLER_DESCRIPTION],
  'bot-architect': ['抹香鲸 · 深潜代码评审与架构权衡'],
  'bot-researcher': ['虎鲸 · 能调用 DSH 工具的执行助手', '虎鲸 · 能调用本地工具的执行助手'],
  'bot-scribe': ['白鲸 · 文案润色与总结'],
}

// A restored Butler keeps its role but has a new history ID.
function profileId(bot: { id: string; canManageBots?: boolean }) {
  return bot.canManageBots ? BUTLER_ID : bot.id
}

export function displayRosterName(bot?: { id: string; name: string; canManageBots?: boolean } | null) {
  return bot ? displayBotName(bot.id, bot.name, bot) : ''
}

export function displayBotDescription(bot?: { id: string; description?: string; canManageBots?: boolean }) {
  if (!bot?.description) return ''
  if (locale !== 'en') return bot.description
  const id = profileId(bot)
  return starters.some(item => item.id === id && item.description === bot.description) ||
    Object.hasOwn(starterDescriptions, id) && starterDescriptions[id]!.includes(bot.description)
    ? t(bot.description) : bot.description
}

// Keep the name saved with a message. Only use the matching profile to identify built-in labels.
export function displayBotName(id: string | undefined, name: string, profile?: { id: string; canManageBots?: boolean }) {
  if (locale !== 'en') return name
  const key = profile && profile.id === id ? profileId(profile) : id
  if (starters.some(item => item.id === key && item.name === name)) return t(name)
  return key === BUTLER_ID && name === BUTLER_NAME ? t(BUTLER_NAME) : name
}

/** Only host-authored notices are translated. Conversation text is opaque. */
export function displayTaskMessage(text: string, message?: Notice): string {
  return message ? formatNotice(message, t) : text
}

export function decisionStatus(reason: TaskDecision['reason']) {
  switch (reason) {
    case 'retry': return t("Waiting for a retry decision")
    case 'evidence': return t("More evidence needed")
    case 'revision': return t("Awaiting approval for another revision")
    case 'choice': return t("Awaiting a decision")
  }
}

export function displayTaskObjective(task: string | Pick<CollabTaskRecord, 'objective' | 'kind' | 'decisionFor'>): string {
  if (typeof task !== 'string' && task.kind === 'decision') {
    switch (task.decisionFor?.reason) {
      case 'retry': return t("Decide whether to retry")
      case 'evidence': return t("Request more evidence")
      case 'revision': return t("Decide on another revision")
      case 'choice': return t("Open question")
      default: return t("Final summary")
    }
  }
  return typeof task === 'string' ? task : task.objective
}

export function displayQuotePreview(text: string): string {
  if (locale !== 'en') return text
  return text
    .replace(/\[代码片段\]/g, '[Code snippet]')
    .replace(/^\[附件\]/, '[Attachment]')
}

export function displayScheduleDetail(detail: string): string {
  if (locale !== 'en') return detail
  if (detail === '未收到任何回复') return 'No replies received'
  return detail
    .replace(/成功 (\d+) 条，失败 (\d+) 条，中断 (\d+) 条/, '$1 succeeded, $2 failed, $3 aborted')
    .replace(/。使用技能：/, '. Skills: ')
    .replace(/。失败的智能体：/, '. Failed agents: ')
    .replace(/。原因：([\s\S]+)$/, (_, reason: string) => '. Reason: ' + t(reason))
}

export function displayError(err: unknown, fallback?: string): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : ''
  const cleaned = raw.replace(/^Error:\s*/i, '').trim()
  if (!cleaned) return fallback ? t(fallback) : ''
  return t(cleaned)
}

export function subscribeLocale(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** The computer's language, used until one is chosen. */
let hostLanguage = (): string | undefined => undefined

function apply(choice = getLanguageChoice()): void {
  locale = choice === 'system' ? languageOf(hostLanguage()) : choice
  for (const listener of [...listeners]) listener()
}

export function setDesktopLanguage(choice: LanguageChoice): boolean {
  apply(choice)
  try {
    if (choice === 'system') localStorage.removeItem('cete.locale')
    else localStorage.setItem('cete.locale', choice)
    return true
  } catch {
    return false
  }
}

/** A language stored in `cete.locale` wins over the host's. */
export function installLocaleBridge(bridge?: {
  getLocale: () => string
  subscribe: (listener: () => void) => () => void
}): () => void {
  hostLanguage = () => bridge?.getLocale()
  apply()
  const off = bridge?.subscribe(() => apply())
  return () => off?.()
}

// Host messages arrive with their values already filled in, so match them by shape.
const hostShapes = Object.entries(enHost).filter(([zh]) => zh.includes('{a}')).map(([zh, english]) => ({
  english,
  names: [...zh.matchAll(/\{([a-c])\}/g)].map(match => match[1]!),
  shape: new RegExp('^' + zh.split(/\{[a-c]\}/).map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('([\\s\\S]+?)') + '$'),
}))

function hostMessage(zh: string): string | undefined {
  if (!/\p{Script=Han}/u.test(zh)) return
  if (Object.hasOwn(enHost, zh)) return enHost[zh]
  for (const { shape, names, english } of hostShapes) {
    const match = shape.exec(zh)
    if (match) return english.replace(/\{([a-c])\}/g, (_, name: string) => t(match[names.indexOf(name) + 1]!))
  }
}

const CONTEXT_PREFIX = /^[a-z][a-z0-9_-]*::/

export function stripContext(key: string): string {
  return key.replace(CONTEXT_PREFIX, '')
}

export function t(key: string, params?: Record<string, string | number>): string {
  const template = locale === 'zh'
    ? (Object.hasOwn(zh, key) ? zh[key]! : stripContext(key))
    : (Object.hasOwn(enContracts, key) ? enContracts[key]! : hostMessage(key) ?? stripContext(key))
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

/** Re-render this tree when the language changes. Call once at each mounted root. */
export function useLocaleRefresh(): void {
  useSyncExternalStore(subscribeLocale, getLocale, getLocale)
}
