import { BUTLER_ID, BUTLER_NAME, BUTLER_DESCRIPTION, LEGACY_BUTLER_DESCRIPTION } from '@cete/contracts/butler.ts'
import { languageOf, type Language } from '@cete/contracts/language.ts'
import { starters } from '@cete/contracts/starters.ts'
import { useSyncExternalStore } from 'react'
import { zh } from './zh-strings.ts'
import { enContracts } from './en-contracts.ts'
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

export function displayTaskMessage(text: string): string {
  if (text === '⚠ 历史记录暂时无法读取') return t(text)
  const dispatch = /^\*\*\[已后台派发 · (按点名顺序执行|并行执行)\]\*\*/.exec(text)
  if (dispatch) return '**' + (dispatch[1] === '并行执行' ? t("Parallel") : t("Sequence")) + '**' + text.slice(dispatch[0].length)
  if (locale !== 'en') return text
  const exact = hostMessage(text)
  if (exact) return exact
  return text
    .replace(/^\*\*\[等待用户答复 · (task-[\w-]+)\]\*\* ([\s\S]+)\n请在后台任务或收件箱中回答，答复后自动继续。\s*$/, (_, id, question) =>
      '**[' + t("Needs your reply") + ' · ' + id + ']** ' + question + '\n' + t("Answer in Tasks or Inbox. The task continues once you reply."))
    .replace(/^(\*\*)?\[(后台任务已完成|后台任务超时终止|后台任务执行失败) · task-/, (_, bold, status) =>
      `${bold ?? ''}[${t(status)} · task-`)
    .replace(/^\*\*\[交付验收\]\*\* (@.+?) 执行，(@.+?) 只读验收，最多返工 (\d+) 次。任务 /, (_, worker, reviewer, count) =>
      '**[' + t("Review delivery") + ']** ' + worker + ' ' + (count === '1'
        ? t("does the work. {reviewer} reviews in read-only mode. Up to 1 revision. Task", { reviewer })
        : t("does the work. {reviewer} reviews in read-only mode. Up to {count} revisions. Task", { reviewer, count })) + ' ')
    .replace(/(@[^\r\n]+?) 已只读验收 · (\d+) 次返工/g, (_, reviewer, count) =>
      reviewer + ' ' + t("completed a read-only review · Revisions: {count}", { count }))
    .replace(/^\*\*\[(已暂停|已恢复|已停止后台任务) · (task-[\w-]+)\]\*\* ([\s\S]+)$/, (_, status, id, body: string) => {
      const translated = body.replace(
        /下游继续等待。发送 (`@.+?`) 可从现有工作区继续。/,
        (__, command: string) => t("Downstream tasks keep waiting. Send {command} to continue from the current workspace.", { command }),
      )
      return '**[' + t(status) + ' · ' + id + ']** ' + (translated === body ? t(body) : translated)
    })
    .replace(/^\*\*\[实时进度 · (task-[\w-]+)\]\*\* ([\s\S]+)$/, (_, id, info: string) => {
      const translated = info
        .replace(/已耗时 (\d+) 秒，工具调用 (\d+) 次。/, 'Elapsed $1s, $2 tool calls. ')
        .replace(/^正在后台执行$/, 'Running in the background')
      return `**[Live progress · ${id}]** ${translated === info ? t(info) : translated.trimEnd()}`
    })
    .replace(/^\*\*\[已收到中途补充指令 · (task-[\w-]+)\]\*\* 已实时注入当前执行会话，将在下一步前按新要求调整推进。$/,
      '**[Guidance received · $1]** Injected into the active run and will apply before the next step.')
    .replace(/^\*\*\[已收到补充指令 · (task-[\w-]+)\]\*\* 已加入补充队列，将在任务执行或恢复时处理。$/,
      '**[Guidance queued · $1]** Queued and will be applied when the task runs or resumes.')
    .replace(/^\*\*\[自动接力已暂停\]\*\* 已达到最大自动接力上限（(\d+) 棒），请确认当前进展并决定是否继续推进。$/,
      '**[Auto-handoff paused]** Reached the maximum auto-handoff limit ($1 hops). Review current progress and decide whether to continue.')
    .replace(/^没有匹配的进行中任务，请在任务面板核对状态。$/,
      'No matching active task found. Check status in the Tasks panel.')
    .replace(/^请指定任务后再操作，例如 (`@[^`]+`)。本次未更改任何任务。$/,
      'Specify a task first, for example $1. No tasks were changed.')
    .replace(/^该任务已暂停。$/, 'That task is already paused.')
    .replace(/^任务尚未开始，可在任务面板取消。$/, 'The task has not started yet. You can cancel it in the Tasks panel.')
    .replace(/后台任务无进展超时（连续 (\d+) 秒无新进展）。如有临时启动的测试服务，请检查并确认已退出。/g,
      'Background task timed out after $1s without progress. If a temporary test server was started, check that it has stopped.')
    .replace(/\n\n完整结果可在任务中心或收件箱查看。\s*$/, '\n\n' + t("Full result available in Tasks or Inbox."))
    .replace(/\[代码\]/g, '[Code]')
}

export function displayTaskObjective(text: string): string {
  if (text.startsWith('[自动唤醒 · 后台任务阶段已收口]')) return t("Review the team's results and summarize the delivery")
  if (locale !== 'en') return text
  return text
    .replace(/已完成后台任务 (task-[\w-]+)。?/g, 'completed background task $1.')
    .replace(/(@[^\s]+) 的后台任务 (task-[\w-]+) 未成功（状态：([^）]+)）：([^\n]*)/g, (_, who, id, status, err: string) =>
      `${who}'s background task ${id} did not succeed (status: ${status}): ${err === '未知原因' ? 'Unknown reason' : t(err)}`)
    .replace(/\[本次交付链完整阶段状态(?: · (run-[\w-]+))?\]/g, (_, chain) =>
      chain ? `[Delivery chain status · ${chain}]` : '[Delivery chain status]')
    .replace(/运行中 (\d+)s/g, 'running $1s')
    .replace(/错误: /g, 'Error: ')
    .replace(/^\[来自 (@[^\]]+?) 的自动交接（前置任务 (task-[\w-]+) 已完成）\]/, '[Auto-handoff from $1 (prerequisite $2 completed)]')
    .replace(/交接说明：/g, 'Handoff notes: ')
    .replace(/请接手继续推进/g, 'Please take over and continue.')
    .replace(/请接手继续回复/g, 'Please take over and reply.')
    .replace(/用户已取消部分工作。仅汇总已完成的成果和取消造成的缺口，不要重新派发或接力。/g,
      'The user canceled part of the work. Summarize only completed outputs and remaining gaps without re-dispatching or handing off.')
    .replace(/按原需求和已有证据判断。仅在缺少必需检查或确需返工时用 cete_delegate_async 派发。复核只报告问题，不改文件，修复交回原作者。证据齐备时按用户要求交付。/g,
      'Evaluate against the original request and available evidence. Use cete_delegate_async only if a required check is missing or rework is needed. Review reports issues without editing files; return fixes to the author. Deliver once evidence is complete.')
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
