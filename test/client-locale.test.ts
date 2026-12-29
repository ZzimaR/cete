import assert from 'node:assert/strict'
import test from 'node:test'
import { displayBotDescription, displayBotName, displayRosterName, displayTaskMessage, installLocaleBridge, t } from '../packages/workbench/src/i18n/index.ts'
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
    const restored = { ...butlerProfile, id: 'bot-restored' }
    assert.equal(displayRosterName(restored), restored.name)
    assert.equal(displayBotName(restored.id, restored.name, restored), restored.name)
    assert.equal(displayBotDescription(restored), restored.description)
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
    assert.equal(t('{count} 位成员', { count: 3 }), '3 members')
    assert.equal(displayTaskMessage('**[后台任务已完成 · task-1]**\n正文'), '**[Background task completed · task-1]**\n正文')
    assert.equal(displayTaskMessage('**[已后台派发 · 并行执行]** @小明'), '**[Dispatched in background · In parallel]** @小明')
    assert.doesNotMatch(displayTaskMessage('**[交付验收]** @A 执行，@B 只读验收，最多返工 2 次。任务 task-2'), /\p{Script=Han}/u)
    assert.equal(displayTaskMessage('**[后台任务已完成 · task-1]**\n\n@A 已只读验收 · 1 次返工\n\n中文正文'), '**[Background task completed · task-1]**\n\n@A completed a read-only review · Revisions: 1\n\n中文正文')
    // Text written by the host keeps the parts it filled in.
    assert.equal(t('验收命令退出码为 1。'), 'The check command exited with code 1.')
    assert.equal(t('用户自己写的一句话'), '用户自己写的一句话')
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
