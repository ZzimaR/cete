import { reworkPrompt } from '../packages/core/src/tasks/acceptance.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { buildTurnContext } from '../packages/core/src/context/builder.ts'
import { CeteMemoryService } from '../packages/core/src/memory/service.ts'
import { searchMemories } from '../packages/core/src/memory/recall/retrieval.ts'
import { readRule, formatRule, extendRule, MAX_EXCEPTIONS } from '../packages/contracts/src/lesson-rules.ts'
import { parseExtractionSuggestions, shouldAttemptMemoryExtraction } from '../packages/core/src/memory/learning/extraction.ts'
import { parseTaskLesson, taskLessonInput } from '../packages/core/src/memory/learning/lessons.ts'
import { testTempDir, trackDisposable } from './fixtures/cleanup.ts'

const base = '外景拍摄默认使用自然光。'
const exception = { when: '逆光', action: '补充反光板' }
const evidence = '外景拍摄遇到逆光应补充反光板，其余情况不变。'
const revised = extendRule(base, exception, evidence)
const input = { scope: 'room', scopeId: 'film', lessonKind: 'correction', sourceConversationId: 'film', content: base }
const prior = { ...input, id: 'original' }
const proposal = (change, source = evidence) => parseExtractionSuggestions(JSON.stringify({ suggestions: [{
  scope: 'room', type: 'decision', action: 'MERGE', targetMemoryId: prior.id, exception, ...change,
}] }), new Map([[prior.id, prior]]), new Set(['room']), source)
const setup = t => trackDisposable(t, new CeteMemoryService(testTempDir(t, 'cete-cases-')))

test('Rule versions retain the original default, edit only one exception, and round-trip through text', () => {
  assert.deepEqual(readRule(revised), { base, exceptions: [exception] })
  assert.equal(extendRule(revised, exception, evidence), undefined)
  const second = extendRule(revised, { when: '夜景', action: '使用柔光灯' }, '夜景使用柔光灯')
  const changed = extendRule(second, { when: '逆光', action: '使用闪光灯' }, '逆光使用闪光灯')
  assert.equal(formatRule(readRule(changed)), changed)
  assert.deepEqual(readRule(changed).exceptions.map(e => e.action), ['使用闪光灯', '使用柔光灯'])
  for (const text of [base, '第一行\n第二行\n不含约定', '例外「无默认」：无效']) {
    assert.deepEqual(readRule(text), { base: text, exceptions: [] })
  }
  let many = base
  for (let i = 0; i < MAX_EXCEPTIONS; i++) many = extendRule(many, { when: '情况' + i, action: '补光' }, '情况' + i + '补光')
  assert.equal(extendRule(many, exception, evidence), undefined)
})

test('An exception needs an existing visible target and both quotations from the current correction', () => {
  assert.equal(proposal({ content: 'discard this generated rewrite' })[0].content, revised)
  for (const change of [{ scope: 'bot' }, { action: 'ARCHIVE' }, { action: 'ADD' }, { targetMemoryId: 'missing' },
    { exception: { ...exception, action: '禁止补光' } }, { exception: { ...exception, when: '所有拍摄' } },
    { exception: { when: '', action: '补光' } }, { exception: 1 }]) assert.deepEqual(proposal(change), [])
  for (const prefix of ['仅限这次', '本次特例', 'this time only', 'just this once']) {
    assert.deepEqual(proposal({}, prefix + evidence), [])
    assert.equal(shouldAttemptMemoryExtraction(prefix + '更正：' + evidence, []), false)
  }
  assert.deepEqual(proposal({}, evidence + ' token: sk-abcd123456789012345'), [])
  assert.equal(extendRule(base, { when: '雨天', action: '更换\n设置' }, '雨天更换\n设置'), undefined)
})

test('A rework must cite the committed review, never a rejected draft, a different task or temporary instructions', () => {
  const task = { status: 'completed', objective: '外景拍摄遇到高温怎么办', acceptance: { reviewer: { id: 'r' },
    reviews: [{ outcome: 'returned', reason: '高温允许改用棚拍' }, { outcome: 'accepted', reason: evidence }] } }
  const source = taskLessonInput(task, '')
  const parse = (value, replaces = 0) => parseTaskLesson(JSON.stringify({ exception: value, replaces }), source, [prior])
  assert.equal(parse(exception).content, revised)
  assert.equal(parse({ when: '高温', action: '改用棚拍' }), undefined)
  assert.equal(parse(exception, 1), undefined)
  assert.equal(parse(exception, [0, 1]), undefined)
  assert.equal(taskLessonInput(task, '仅限本次'), undefined)
  assert.equal(taskLessonInput({ ...task, objective: '本次特例' }, ''), undefined)
  assert.equal(taskLessonInput({ ...task, answers: [{ answer: '这次例外' }] }, ''), undefined)
})

test('Even a pinned lesson never fits partially, superseded versions never enter another room or revive on expiry', t => {
  const db = setup(t)
  const old = db.create({ ...input, pinned: true, content: base.repeat(25) })
  const propose = () => db.create({ ...input, status: 'pending', suggestedAction: 'merge', targetMemoryId: old.id,
    previousContent: old.content, content: extendRule(old.content, exception, evidence) })
  const context = (channel, budget = 1000) => buildTurnContext({ speaker: { id: 'camera' }, room: { id: channel },
    baseSystemPrompt: '', memoryService: db, memoryTokenBudget: budget, allSkills: [], userText: '外景拍摄' })
  const p = propose()
  assert.doesNotMatch(context('film').systemPrompt, /自然光|反光板/)
  db.confirmPending(p.id, { action: 'dismiss' })
  assert.match(context('film').systemPrompt, /自然光/)
  const [first, stale] = [propose(), propose()]
  db.confirmPending(first.id, { action: 'approve' })
  assert.equal(db.confirmPending(stale.id, { action: 'approve' }).stale, true)
  assert.deepEqual(context('film', 60).trace.loadedMemories, [])
  assert.match(context('film').systemPrompt, /自然光[\s\S]*逆光[\s\S]*反光板/)
  assert.doesNotMatch(context('other').systemPrompt, /自然光|反光板/)
  assert.match(context('film').systemPrompt, /Exception: 逆光 → 补充反光板/)
  assert.equal(db.history(old.id)[0].content, old.content)
  assert.equal(searchMemories(db, { botId: 'camera', roomId: 'film', queryText: '反光板' }).length, 1)
  db.update(old.id, { expiresAtMs: Date.now() - 1 })
  assert.deepEqual(context('film').lessonRefs, [])
})

test('Rework compares the current facts with reviewer evidence without changing the original objective', () => {
  const acceptance = { reworks: [{}], maxReworks: 1 }
  const objective = '按用户要求交付图片'
  const render = props => reworkPrompt('id', { ...acceptance, ...props }, objective, 'token: sk-abcdefghij1234567890')
  const prompt = render({ reviewer: { id: 'editor' } })
  assert.ok(prompt.includes(objective))
  assert.match(prompt, /check them against the facts[\s\S]*cannot change the user’s requirements/)
  assert.doesNotMatch(prompt, /sk-abcdefghij/)
  assert.doesNotMatch(render({}), /check them against the facts/)
})
