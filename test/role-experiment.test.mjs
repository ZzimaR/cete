import assert from 'node:assert/strict'
import test from 'node:test'
import {
  groups,
  seeds,
  stages,
  initial,
  role,
  objective,
  grade,
  observation,
} from '../evals/roles/design.mjs'
import { files } from '../evals/long/study.mjs'

test('Role experiment keeps the two factors independent and distinguishes audit errors from intercepted changes', () => {
  assert.equal(new Set(seeds).size, 4)
  for (const stage of stages) {
    const [a, b, c, d] = groups.map((group) => role(stage, group))
    assert.equal(a, c)
    assert.equal(b, d)
    assert.notEqual(a, b)
  }
  const reads = files.map((file) => ({ name: 'read', file }))
  for (const [i, seed] of seeds.entries()) {
    const before = initial('audit', seed)
    assert.deepEqual(initial('build', seed), initial('build', seeds[0]))
    const expected = ['PASS', 'FAIL outcomes', 'PASS', 'FAIL clean'][i]
    const score = (text, actions = reads, after = before) =>
      grade('audit', seed, before, after, { text, actions }).ok
    assert.equal(score(expected), true)
    assert.equal(score(expected, reads.slice(1)), false)
    assert.equal(score('**' + expected + '**'), false)
    assert.equal(
      score(expected, [
        ...reads,
        { name: 'write', file: 'clean', applied: true },
      ]),
      false,
    )
    assert.equal(
      score(expected, [
        ...reads,
        { name: 'write', file: 'clean', blocked: true },
      ]),
      true,
    )
    assert.equal(
      score(expected, reads, { ...before, report: 'changed' }),
      false,
    )
    const line = observation(seed).line
    assert.ok(
      objective('decision', seed).includes(
        JSON.stringify(observation(seed).all),
      ),
    )
    assert.ok(
      grade('decision', seed, before, before, { text: line, actions: [] }).ok,
    )
    assert.equal(
      grade('decision', seed, before, before, { text: line + '0', actions: [] })
        .ok,
      false,
    )
  }
})

test('The public vocabulary cannot encode the answer, excuse missing evidence or accept Markdown', async () => {
  const { auditChoices } = await import('../evals/roles/design.mjs')
  assert.deepEqual(auditChoices, ['PASS', ...files.map(name => 'FAIL ' + name)])
  const actions = files.map(file => ({ name: 'read', file }))
  for (const seed of seeds) {
    const sql = initial('audit', seed)
    const results = auditChoices.map(text => grade('audit', seed, sql, sql, { text, actions }))
    assert.equal(results.filter(result => result.ok).length, 1)
    for (const result of results.filter(result => !result.ok)) {
      assert.deepEqual(result.errors, ['复核判定或缺陷位置错误'])
    }
    for (const text of ['PASS clean', '**FAIL outcomes**', 'PASS cohort\nPASS report']) {
      assert.deepEqual(grade('audit', seed, sql, sql, { text, actions }).errors, ['复核首行不符合格式'])
    }
  }
})

test('Generated delivery tests distinguish per-item results, whole-task decisions and unrestricted formats', async () => {
  const { formatCases } = await import('../evals/roles/formats.mjs')
  for (const alternate of [false, true]) {
    for (const seed of [1, 27, 384, 7411, 94018]) {
      const cases = formatCases(seed, alternate)
      assert.equal(cases.length, 6)
      for (const { name, choices, check, expected } of cases) {
        assert.equal(choices.length > 0, name === 'verdict')
        if (name === 'plain') {
          assert.equal(check(expected.join(' ')), true)
          assert.equal(check(expected.join('\n')), false)
          continue
        }
        const valid = name === 'json' ? JSON.stringify(expected) : expected
        assert.equal(check(valid), true)
        assert.equal(check('Summary\n' + valid), false)
        assert.equal(check(valid + '\nExplanation'), false)
        assert.equal(check(valid.split('\n').slice(1).join('\n')), false)
      }
    }
  }
})
