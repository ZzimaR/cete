import { BUTLER_ID, BUTLER_NAME, BUTLER_DESCRIPTION, LEGACY_BUTLER_DESCRIPTION } from '@cete/contracts/butler.ts'
import { languageOf, type Language } from '@cete/contracts/language.ts'
import { starters } from '@cete/contracts/starters.ts'
import { useSyncExternalStore } from 'react'
import { en } from './en-strings.ts'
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
  const id = profileId(bot)
  return starters.some(item => item.id === id && item.description === bot.description) ||
    Object.hasOwn(starterDescriptions, id) && starterDescriptions[id]!.includes(bot.description)
    ? t(bot.description) : bot.description
}

// Keep the name saved with a message. Only use the matching profile to identify built-in labels.
export function displayBotName(id: string | undefined, name: string, profile?: { id: string; canManageBots?: boolean }) {
  const key = profile && profile.id === id ? profileId(profile) : id
  if (starters.some(item => item.id === key && item.name === name)) return t(name)
  return key === BUTLER_ID && name === BUTLER_NAME ? t(BUTLER_NAME) : name
}

export function displayTaskMessage(text: string): string {
  if (text === '⚠ 历史记录暂时无法读取') return t(text)
  if (locale !== 'en') return text
  return text
    .replace(/^\*\*\[等待用户答复 · (task-[\w-]+)\]\*\* ([\s\S]+)\n请在后台任务或收件箱中回答，答复后自动继续。$/, (_, id, question) =>
      '**[' + t("等你答复") + ' · ' + id + ']** ' + question + '\n' + t("请在后台任务或收件箱中回答，答复后自动继续。"))
    .replace(/^(\*\*)?\[(后台任务已完成|后台任务超时终止|后台任务执行失败) · task-/, (_, bold, status) =>
      `${bold ?? ''}[${t(status)} · task-`)
    .replace(/^\*\*\[已后台派发 · (按点名顺序执行|并行执行)\]/, (_, mode) =>
      '**[' + t("已后台派发") + ' · ' + t(mode) + ']')
    .replace(/^\*\*\[交付验收\]\*\* (@.+?) 执行，(@.+?) 只读验收，最多返工 (\d+) 次。任务 /, (_, worker, reviewer, count) =>
      '**[' + t("交付验收") + ']** ' + worker + ' ' + t("执行，{reviewer} 只读验收，最多返工 {count} 次。任务", { reviewer, count }) + ' ')
    .replace(/^(\*\*\[Background task completed · task-[\w-]+\]\*\*\n\n@.+?) 已只读验收 · (\d+) 次返工/, (_, header, count) =>
      header + ' ' + t("已只读验收 · {count} 次返工", { count }))
    .replace(/^\*\*\[(已暂停|已恢复|已停止后台任务) · (task-[\w-]+)\]\*\* (.+)$/, (_, status, id, body) => {
      const command = /下游继续等待。发送 (`@.+`) 可从现有工作区继续。/.exec(body)
      return '**[' + t(status) + ' · ' + id + ']** ' + (command
        ? t("下游继续等待。发送 {command} 可从现有工作区继续。", { command: command[1]! }) : t(body))
    })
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

export function t(zh: string, params?: Record<string, string | number>): string {
  const template = locale !== 'en' ? zh : Object.hasOwn(en, zh) ? en[zh]! : hostMessage(zh) ?? zh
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
