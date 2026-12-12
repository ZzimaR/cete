import assert from 'node:assert/strict'
import test from 'node:test'
import { displayBotName, displayTaskMessage, installLocaleBridge, t } from '../src/client/i18n.ts'
import { BUTLER_QUICK_PROMPTS } from '../src/shared/butler.ts'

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
    locale = 'en-US'
    notify!()
    assert.equal(displayBotName('bot-assistant', 'Cete 管家'), 'Cete Butler')
    assert.equal(displayBotName('bot-assistant', '自定义'), '自定义')
    assert.equal(displayBotName('other', 'Cete 管家'), 'Cete 管家')
    assert.equal(t('已深度思考（{duration}）', { duration: '7.1 s' }), 'Thought for 7.1 s')
    assert.equal(displayTaskMessage('**[后台任务已完成 · task-1]**\n正文'), '**[Background task completed · task-1]**\n正文')
    for (const item of BUTLER_QUICK_PROMPTS) {
      for (const label of [item.title, item.desc, item.prompt]) assert.doesNotMatch(t(label), /\p{Script=Han}/u)
    }
  } finally {
    locale = 'zh-CN'
    notify?.()
    dispose()
  }
  assert.equal(notify, undefined)
})
