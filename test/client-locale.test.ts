import assert from 'node:assert/strict'
import test from 'node:test'
import { notice, formatNotice } from '../packages/contracts/src/notice.ts'
import { buildQuotePreview, sanitizeMessageQuote } from '../packages/contracts/src/quote.ts'
import { apiError } from '../packages/workbench/src/api/http.ts'
import { formatTokenCount } from '../packages/workbench/src/i18n/format.ts'
import { tFor } from '../packages/workbench/src/i18n/translate.ts'
import {
  displayBotDescription, displayBotName, displayError, displayQuotePreview,
  displayRosterName, displayScheduleDetail, displayTaskMessage, displayTaskObjective,
  getLanguageChoice, getLocale, installLocaleBridge, setDesktopLanguage, stripContext, subscribeLocale, t,
} from '../packages/workbench/src/i18n/index.ts'
import { butlerProfile } from '../packages/contracts/src/butler.ts'
import { starters } from '../packages/contracts/src/starters.ts'
import { languageOf } from '../packages/contracts/src/language.ts'
import { STARTER_PROMPTS } from '../packages/workbench/src/features/onboarding/starterPrompts.ts'

test('the interface follows Chinese systems in Chinese and every other one in English', () => {
  for (const tag of ['zh', 'zh-CN', 'zh-Hant-TW', 'ZH-hk', undefined, '']) assert.equal(languageOf(tag), 'zh', tag)
  for (const tag of ['en', 'en-US', 'ja-JP', 'de', 'zha']) assert.equal(languageOf(tag), 'en', tag)
})

test('switching languages updates persisted Butler labels, prompts and completed turn metadata', () => {
  let locale = 'zh-CN'
  let notify: (() => void) | undefined
  const dispose = installLocaleBridge({
    getLocale: () => locale,
    subscribe(listener) {
      notify = listener
      return () => { notify = undefined }
    },
  })
  try {
    assert.equal(displayBotName('bot-assistant', 'Cete 管家'), 'Cete 管家')
    assert.equal(displayBotName('bot-researcher', 'Orca'), 'Orca')
    const restored = { ...butlerProfile, id: 'bot-restored' }
    assert.equal(displayRosterName(restored), restored.name)
    assert.equal(displayBotName(restored.id, restored.name, restored), restored.name)
    assert.equal(displayBotDescription(restored), restored.description)
    assert.equal(t('{count} members', { count: 3 }), '3 位成员')
    assert.equal(t('Source'), '来源')
    assert.equal(t('code::Source'), '源码')
    assert.equal(stripContext('code::Source'), 'Source')
    assert.equal(stripContext('Source'), 'Source')
    for (const [kind, items] of Object.entries(STARTER_PROMPTS)) {
      for (const item of items) for (const label of [item.label, item.prompt]) assert.match(t(label), /\p{Script=Han}/u, `${kind}: ${label}`)
    }
    locale = 'en-US'
    notify!()
    assert.equal(displayBotName('bot-assistant', 'Cete 管家'), 'Cete Butler')
    assert.equal(displayRosterName(restored), 'Cete Butler')
    const renamed = { ...restored, name: 'Personal assistant' }
    assert.equal(displayBotName(restored.id, restored.name, renamed), 'Cete Butler')
    assert.equal(displayBotName(restored.id, '曾用名', renamed), '曾用名')
    assert.equal(displayBotName('deleted', restored.name, renamed), restored.name)
    assert.equal(displayBotName('deleted', restored.name, undefined), restored.name)
    for (const member of starters) {
      if ('members' in member) continue
      assert.doesNotMatch(displayBotDescription(member), /\p{Script=Han}/u)
      assert.equal(displayBotDescription({ ...member, description: '我的简介' }), '我的简介')
    }
    assert.match(displayBotDescription(restored), /^Create agents and rooms/)
    assert.equal(displayRosterName({ ...restored, name: '自定义' }), '自定义')
    assert.equal(displayBotDescription({ ...restored, description: '自定义' }), '自定义')
    assert.equal(displayRosterName({ ...restored, canManageBots: false }), restored.name)
    assert.equal(displayBotDescription({ ...restored, canManageBots: false }), restored.description)
    assert.equal(displayBotName('bot-assistant', '自定义'), '自定义')
    assert.equal(displayBotName('other', 'Cete 管家'), 'Cete 管家')
    assert.equal(t('{count} members', { count: 3 }), '3 members')
    assert.equal(t('Source'), 'Source')
    assert.equal(t('code::Source'), 'Source')
    const text = '用户发来的原文 [代码] {id} **[后台任务已完成 · task-7]**'
    const receipt = notice('**[Background task completed · {id}]**\n\n{review}{body}{more}', {
      id: 'task-1', body: text, more: '', review: notice('@{reviewer} completed a read-only review · Revisions {count}\n\n',
        { reviewer: '小明', count: 2 }),
    })
    assert.equal(displayTaskMessage(text), text)
    assert.equal(displayTaskMessage('', receipt), formatNotice(receipt))
    locale = 'zh-CN'
    notify?.()
    assert.equal(displayTaskMessage('', receipt), '**[后台任务已完成 · task-1]**\n\n@小明 已只读验收 · 2 次返工\n\n' + text)
    locale = 'en'
    notify?.()
    // Text written by the host keeps the parts it filled in.
    assert.equal(t('验收命令退出码为 1。'), 'The check command exited with code 1.')
    assert.equal(t('用户自己写的一句话'), '用户自己写的一句话')
    assert.equal(t('网页返回 HTTP 403。'), 'The page returned HTTP 403.')
    assert.equal(t('ACP 进程已退出：boom'), 'ACP process exited: boom')
    assert.equal(t('未知引擎'), 'Unknown engine')
    assert.equal(displayError(new Error('任务已由用户取消')), 'Task canceled by user')
    assert.equal(displayQuotePreview({ preview: 'Check [代码片段] here' }), 'Check [代码片段] here')
    assert.equal(displayQuotePreview({ preview: '[附件] a.png' }), '[附件] a.png')
    assert.equal(displayTaskObjective('用户的原始目标'), '用户的原始目标')
    assert.equal(displayScheduleDetail('成功 2 条，失败 1 条，中断 0 条。使用技能：v1。失败的智能体：Dev。原因：工具执行超时。'),
      '2 succeeded, 1 failed, 0 aborted. Skills: v1. Failed agents: Dev. Reason: 工具执行超时。')
    assert.equal(displayScheduleDetail('Model output: 成功 2 条，失败 1 条，中断 0 条'), 'Model output: 成功 2 条，失败 1 条，中断 0 条')
    for (const [kind, items] of Object.entries(STARTER_PROMPTS)) {
      assert.ok(items.length > 4, kind + ' needs a second batch')
      assert.equal(new Set(items.map(item => item.label)).size, items.length)
      for (const item of items) for (const label of [item.label, item.prompt]) assert.doesNotMatch(t(label), /\p{Script=Han}/u)
    }
  } finally {
    locale = 'zh-CN'
    notify?.()
    dispose()
  }
  assert.equal(notify, undefined)
})

test('an explicit language wins over the system and re-renders structured messages', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  let stored: string | null = null
  let system = 'zh-CN'
  let notify: () => void = () => {}
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: () => stored,
    setItem: (_key: string, value: string) => { stored = value },
    removeItem: () => { stored = null },
  } })
  const stop = installLocaleBridge({ getLocale: () => system, subscribe: listener => { notify = listener; return () => {} } })
  const seen: string[] = []
  const unsubscribe = subscribeLocale(() => seen.push(`${getLanguageChoice()}:${getLocale()}`))
  try {
    const error = apiError(500, { error: 'Source: code::Source', code: 'CODE', notice: notice('{name}: {preview}', {
      name: 'Source', preview: 'code::Source',
    }) })
    const quote = sanitizeMessageQuote({ messageId: 'm1', role: 'bot', senderName: 'Bot',
      ...buildQuotePreview('[代码片段] [Code snippet]\n```ts\nreturn 1\n```'),
    })!
    assert.equal(getLocale(), 'zh')
    assert.equal(displayQuotePreview(quote), '[代码片段] [Code snippet] [代码片段]')
    assert.equal(displayError(error), 'Source：code::Source')
    assert.equal(error.cause, 'CODE')
    assert.equal(displayError(apiError(400, { error: 'No replies received', notice: { key: 'Source', params: [1] } })), t('No replies received'))
    assert.equal(tFor('en', 'code::Source'), 'Source')
    assert.equal(tFor('zh', 'code::Source'), '源码')
    assert.equal(formatTokenCount(20_000, true), '2万 Token')
    assert.equal(setDesktopLanguage('en'), true)
    notify()
    assert.equal(getLocale(), 'en')
    assert.equal(displayQuotePreview(quote), '[代码片段] [Code snippet] [Code snippet]')
    assert.equal(displayQuotePreview({ preview: '[附件]', previewLabels: [] }), '[附件]')
    assert.equal(displayError(error), 'Source: code::Source')
    assert.equal(formatTokenCount(1), '1 token')
    assert.equal(formatTokenCount(20_000, true), '20K tokens')
    assert.equal(setDesktopLanguage('system'), true)
    system = 'en-GB'
    notify()
    assert.deepEqual(seen, ['en:en', 'en:en', 'system:zh', 'system:en'])
  } finally {
    unsubscribe()
    stop()
    if (original) Object.defineProperty(globalThis, 'localStorage', original)
    else Reflect.deleteProperty(globalThis, 'localStorage')
    installLocaleBridge()
  }
})
