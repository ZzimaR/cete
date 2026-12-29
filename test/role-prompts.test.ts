import assert from 'node:assert/strict'
import test from 'node:test'
import { BUTLER_CREATION_GUIDANCE, BUTLER_SYSTEM_PROMPT } from '../packages/contracts/src/butler.ts'
import { ASSIGNMENT_GUIDANCE, ROLE_DESIGN, ROLE_TEMPLATES } from '../packages/contracts/src/roles.ts'
import { starters } from '../packages/contracts/src/starters.ts'
import { CeteStore } from '../packages/core/src/store.ts'
import { testTempDir } from './fixtures/cleanup.ts'

test('starter instructions still fit a renamed agent and a name collision in either language', t => {
  for (const language of ['zh', 'en'] as const) {
    const store = new CeteStore(testTempDir(t, 'cete-starter-roles-'), { language: () => language })
    for (const starter of starters) {
      if (!('prompt' in starter)) continue
      store.saveBot({ name: starter.name, kind: 'bot' })
      const bot = store.openStarter(starter.id)
      assert.notEqual(bot.name, starter.name)
      assert.equal(bot.mode, starter.mode)
      assert.equal(bot.systemPrompt, starter.prompt[language])
      assert.doesNotMatch(bot.systemPrompt, new RegExp(starter.name, 'i'))
      assert.doesNotMatch(bot.systemPrompt, /虎鲸|白鲸|抹香鲸|whale|beluga/i)
      store.saveBot({ id: bot.id, name: 'Renamed ' + starter.id })
      assert.equal(store.openStarter(starter.id).systemPrompt, bot.systemPrompt)
    }
  }
})

test('role prompts leave reply language to the runtime and keep native work in Agent roles', () => {
  const native = ROLE_TEMPLATES.filter(role => role.mode === 'agent').map(role => role.id)
  assert.deepEqual(native.sort(), ['analyst', 'developer', 'reviewer', 'tester'])
  for (const role of ROLE_TEMPLATES) {
    assert.match(role.prompt, /\p{Script=Han}/u)
    assert.doesNotMatch(role.en.prompt, /\p{Script=Han}/u)
    for (const prompt of [role.prompt, role.en.prompt]) {
      assert.doesNotMatch(prompt, /用(?:中文|英文|用户的?语言)(?:回复|回答)|(?:respond|reply|answer) in (?:English|Chinese|the user's language)/i)
    }
  }
  assert.doesNotMatch(ROLE_DESIGN, /\p{Script=Han}/u)
  assert.ok(BUTLER_CREATION_GUIDANCE.includes(ROLE_DESIGN))
  for (const prompt of Object.values(BUTLER_SYSTEM_PROMPT)) assert.match(prompt, /Chat.*Agent/)
})

test('delivery roles distinguish independent evidence from missing checks in both languages', () => {
  const check = (id: string, zh: RegExp, en: RegExp) => {
    const role = ROLE_TEMPLATES.find(item => item.id === id)!
    assert.match(role.prompt, zh)
    assert.match(role.en.prompt, en)
  }
  check('coordinator', /独立复核.*复验/, /independent review.*recheck/i)
  check('reviewer', /不修改文件.*未验证/, /leave files unchanged.*unverified/i)
  check('researcher', /摘要.*全文.*同源/, /abstract.*full text.*same study/i)
  check('developer', /复现.*根因.*未运行/, /reproduce.*cause.*not run/i)
  assert.match(ASSIGNMENT_GUIDANCE, /inspectOnly.*shell/)
})
