import assert from 'node:assert/strict'
import test from 'node:test'
import {
  displayBotDescription, displayBotName, displayError, displayQuotePreview,
  displayRosterName, displayScheduleDetail, displayTaskMessage, displayTaskObjective,
  installLocaleBridge, stripContext, t,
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
    assert.equal(displayTaskMessage('**[后台任务已完成 · task-1]**\n正文'), '**[Background task completed · task-1]**\n正文')
    assert.equal(displayTaskMessage('**[已后台派发 · 并行执行]** @小明'), '**Parallel** @小明')
    assert.equal(displayTaskMessage('**[已后台派发 · 按点名顺序执行]** @A → @B'), '**Sequence** @A → @B')
    assert.doesNotMatch(displayTaskMessage('**[交付验收]** @A 执行，@B 只读验收，最多返工 2 次。任务 task-2'), /\p{Script=Han}/u)
    assert.equal(displayTaskMessage('**[后台任务已完成 · task-1]**\n\n@A 已只读验收 · 1 次返工\n\n中文正文'), '**[Background task completed · task-1]**\n\n@A completed a read-only review · Revisions: 1\n\n中文正文')
    // Text written by the host keeps the parts it filled in.
    assert.equal(t('验收命令退出码为 1。'), 'The check command exited with code 1.')
    assert.equal(t('用户自己写的一句话'), '用户自己写的一句话')
    assert.equal(t('网页返回 HTTP 403。'), 'The page returned HTTP 403.')
    assert.equal(t('ACP 进程已退出：boom'), 'ACP process exited: boom')
    assert.equal(t('未知引擎'), 'Unknown engine')
    assert.equal(displayError(new Error('任务已由用户取消')), 'Task canceled by user')
    assert.equal(displayQuotePreview('Check [代码片段] here'), 'Check [Code snippet] here')
    assert.equal(displayQuotePreview('[附件] a.png'), '[Attachment] a.png')
    assert.doesNotMatch(displayTaskMessage('**[实时进度 · task-1]** 已耗时 12 秒，工具调用 4 次。'), /\p{Script=Han}/u)
    assert.doesNotMatch(displayTaskMessage('**[已收到中途补充指令 · task-1]** 已实时注入当前执行会话，将在下一步前按新要求调整推进。'), /\p{Script=Han}/u)
    assert.doesNotMatch(displayTaskMessage('**[自动接力已暂停]** 已达到最大自动接力上限（12 棒），请确认当前进展并决定是否继续推进。'), /\p{Script=Han}/u)
    assert.doesNotMatch(displayTaskMessage('Result\n\n完整结果可在任务中心或收件箱查看。'), /\p{Script=Han}/u)
    assert.match(displayTaskMessage('**[交付验收]** @Dev 执行，@QA 只读验收，最多返工 1 次。任务 123'), /1 revision\. Task/)
    assert.doesNotMatch(displayTaskObjective('[自动唤醒 · 后台任务阶段已收口]\n\n@Reviewer 已完成后台任务 task-1。\n\n[本次交付链完整阶段状态 · run-1]\n按原需求和已有证据判断。仅在缺少必需检查或确需返工时用 cete_delegate_async 派发。复核只报告问题，不改文件，修复交回原作者。证据齐备时按用户要求交付。'), /\p{Script=Han}/u)
    assert.doesNotMatch(displayTaskObjective('[来自 @Developer 的自动交接（前置任务 task-1 已完成）]\n\n交接说明：请接手继续推进'), /\p{Script=Han}/u)
    assert.doesNotMatch(displayScheduleDetail('成功 2 条，失败 1 条，中断 0 条。使用技能：v1。失败的智能体：Dev。原因：工具执行超时。'), /\p{Script=Han}/u)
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
