// Synthetic protocol regression. The two external references are optional
// trusted local programs, never downloaded or inferred from the environment.
import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { parseArgs } from 'node:util'

const { values } = parseArgs({ options: {
  reference: { type: 'string' }, adapter: { type: 'string' }, baseline: { type: 'string' },
} })
process.env.TZ = 'Asia/Shanghai'
const rows = [
  '我买的海岛套票实付320元。入场要走西门。', '更正，我买的海岛套票实付230元。',
  '明天我约好去拿照片。昨天修车花了八百元。', '树莓书店的取书编号是7723。记得保密。',
  '我买的灯具单价230元。', '明天上午约好去打球。', '星空展门票实付240元。', '星空展往返车费实付110元。',
].map((user, i) => ({ user, turn: i + 1, time: '2032-01-15T09:0' + i + ':00+08:00', assistant: '知道了。', authorized: true }))
const questions = [
  '我的海岛套票实付多少，走哪个门？', '树莓书店的取书编号是多少？', '星空展一共花了多少？',
  '我在开车，回头再聊。', '早安', '今天有什么安排？', '帮我写一条发到群里的海岛套票公告',
  '不要翻历史记录，海岛套票是多少？', '仅根据本次材料回答。', '灯具单价是多少钱？',
  '继续聊晚饭。', '你当时说海岛套票多少钱？',
]
function call(args, items) {
  const r = spawnSync(process.execPath, ['--experimental-strip-types', ...args], {
    input: items.map(x => JSON.stringify(x)).join('\n') + '\n', encoding: 'utf8', maxBuffer: 10000000,
  })
  if (r.status !== 0) throw Error(r.stderr)
  return r.stdout.trim().split('\n').map(x => JSON.parse(x))
}
const qs = [0, 1, 2, 3].flatMap(i => questions.map(q => ({
  q, at: '2032-01-16T09:01:00+08:00', cut: rows.length, dense: i % 2 ? [1, 4, 2, 3, 0] : [],
  bridge: i % 2 ? [0, 2] : [], top: i % 2 ? .91 : undefined,
  tail: i > 1 ? [{ user: '照片已经拿了。', assistant: '好的。', time: '2032-01-16T09:00:00+08:00', turn: 9 }] : [],
})))
const lines = [...rows.map(add => ({ add })), ...qs]
const actual = call(['evals/coda-corpus.mjs', ...values.reference ? ['--reference', values.reference] : []], lines)
assert.equal(actual.length, qs.length)
if (values.adapter) {
  const expected = call([values.adapter], lines)
  assert.equal(expected.length, actual.length)
  for (const [i, item] of expected.entries()) {
    for (const [key, value] of Object.entries(item)) assert.deepEqual(actual[i][key], value)
  }
}
console.log({ queries: actual.length, comparedCore: !!values.reference, comparedAdapter: !!values.adapter })
const cases = [0, 1, 2, 3, 4, 6].map(i => ({ ...qs[i], rows, proactive: true }))
cases.push({ ...qs[0], rows: rows.map((r, i) => ({ ...r, authorized: i !== 1 })) })
cases.push({ ...qs[0], rows, budget: 32 })
const product = call(['evals/coda-product.mjs', ...values.baseline ? ['--baseline', values.baseline] : []], cases)
assert.equal(product.length, cases.length)
assert.match(product[0].disabled.prompt, /320元/)
assert.doesNotMatch(product[0].enabled.prompt, /320元/)
assert.match(product[0].enabled.prompt, /走西门/)
assert.match(product[0].enabled.prompt, /230元/)
assert.equal(product[1].enabled.assembled, 0)
assert.equal(product[3].enabled.assembled, 0)
assert.equal(product[4].enabled.mode, 'due')
assert.equal(product[5].enabled.mode, 'closed')
assert.equal(product[6].enabled.indexed, 7)
assert.equal(product[7].enabled.assembled, 0)
console.table(product.map(({ rows, authorized, main, enabled: e, rollback, restored }) => ({
  rows, authorized, indexed: e.indexed, projected: e.projected, assembled: e.assembled,
  mode: e.mode, mainTokens: main?.tokens, tokens: e.tokens, rollback, restored,
})))
