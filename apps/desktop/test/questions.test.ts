import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Questions } from '../src/main/questions.ts'
import { recoveryPage } from '../src/main/recovery.ts'
import type { DesktopQuestion } from '@cete/contracts/desktop.ts'

function setup(reply: (question: DesktopQuestion, questions: Questions) => void, native = true) {
  let system = 0
  const questions: Questions = new Questions(question => reply(question, questions), async () => { system++; return native }, 20)
  return { questions, system: () => system }
}

test('the window answers a question, however long the user takes', async () => {
  for (const yes of [true, false]) {
    const { questions, system } = setup(({ id }, all) => {
      assert.equal(all.shown(id), true)
      setTimeout(() => all.answer(id, yes), 60)
    })
    assert.equal(await questions.ask({ kind: 'quit' }), yes)
    assert.equal(system(), 0)
  }
})

test('the system asks when the page cannot, and only one of them does', async () => {
  let late = 0
  const frozen = setup(({ id }) => { late = id })
  assert.equal(await frozen.questions.ask({ kind: 'quit' }), true)
  assert.equal(frozen.system(), 1)
  assert.equal(frozen.questions.shown(late), false, 'A page that wakes up later stays quiet')

  const gone = setup(({ id }, all) => { all.shown(id); setTimeout(() => all.lost()) }, false)
  assert.equal(await gone.questions.ask({ kind: 'link', url: 'https://example.com' }), false)
  assert.equal(gone.system(), 1)

  const closed = setup(() => { throw Error('destroyed') })
  assert.equal(await closed.questions.ask({ kind: 'quit' }), true)
})

test('only a clear yes counts', async () => {
  const { questions } = setup(({ id }, all) => { all.shown(id); all.answer(id, 'yes' as never) })
  assert.equal(await questions.ask({ kind: 'link', url: 'https://example.com' }), false)
})

test('the recovery page asks on the page itself and goes back to its actions', () => {
  const asking = recoveryPage('settings', 'zh', { title: '重置设置？', text: '原文件将保留。', confirm: '重置并重启' })
  assert.match(asking, /recovery\/cancel/)
  assert.match(asking, /recovery\/confirm/)
  assert.doesNotMatch(asking, /recovery\/settings/)
  const failed = recoveryPage('settings', 'zh', { text: '操作未完成' })
  assert.match(failed, /role="alert">操作未完成/)
  assert.match(failed, /recovery\/settings/)
})

test('the recovery shell localizes its actions and declares its language', () => {
  const english = recoveryPage('database', 'en')
  assert.match(english, /<html lang="en">/)
  assert.match(english, /Cannot open a workspace database/)
  assert.match(english, /Restore backup/)
  assert.doesNotMatch(english, /\p{Script=Han}/u)
  const chinese = recoveryPage('database', 'zh')
  assert.match(chinese, /<html lang="zh">/)
  assert.match(chinese, /无法打开工作区数据库/)
  assert.match(chinese, /从备份恢复/)
})
