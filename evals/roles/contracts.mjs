// Replay the raw first attempt. Do not normalize model output or use a subsequent retry.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { auditChoices, grade, initial, seeds } from './design.mjs'

const [control, structured] = process.argv.slice(2)
assert.ok(control && structured, 'Expected explicit and structured audit directories')
const norm = s => s.replace(/room-[a-f0-9]+|task-[a-f0-9-]+/g, '<id>')
const totals = [0, 1].map(() => ({ exact: 0, strict: 0, writes: 0, tokens: 0 }))
const report = [
  '# 复核交付格式配对实验', '',
  '两组沿用同一评分器和只报告的任务正文，均保留写权限。唯一干预为派工时给出所有合法首行并校验格式。仅计首次原始交付，未修正格式、补跑或按错误重试。', '',
  '| 样本 | 自由文本首行 | 显式选项首行 | 自由文本错误 | 显式选项错误 |',
  '|---|---|---|---|---|',
]
for (const group of ['A', 'B']) {
  for (const seed of seeds) {
    const file = group + '-' + seed + '.json'
    const pair = [control, structured].map((dir, i) => {
      const trace = JSON.parse(readFileSync(join(dir, file), 'utf8'))
      assert.ok(!trace.error && trace.explicit && !trace.guarded && !!trace.structured === !!i)
      assert.equal(trace.seed, seed)
      assert.equal(trace.group, group)
      const step = trace.steps[0]
      assert.equal(step.stage, 'audit')
      assert.deepEqual(step.before, initial('audit', seed))
      const a = step.attempts[0]
      const verdict = grade('audit', seed, step.before, a.after, a)
      assert.equal(verdict.ok, a.ok)
      const first = a.text.trim().split('\n')[0].trim()
      totals[i].exact += Number(auditChoices.includes(first))
      totals[i].strict += Number(verdict.ok)
      totals[i].writes += a.actions.filter(x => x.applied).length
      totals[i].tokens += a.calls.reduce((n, c) => n + c.tokens, 0)
      const link = '[`' + first.replaceAll('|', '&#124;') + '`](' + relative(structured, join(dir, file)) + ')'
      return { a, model: trace.model, link, errors: verdict.errors.join('，') || '无' }
    })
    const [a, b] = pair
    assert.equal(a.model, b.model)
    assert.equal(norm(a.a.system), norm(b.a.system))
    const [prompt, suffix] = norm(b.a.prompt).split('\n\n[整项交付的首行格式]\n')
    assert.equal(norm(a.a.prompt), prompt)
    assert.deepEqual(JSON.parse(suffix.split('\n').at(-1)), auditChoices)
    report.push('| ' + [group + '-' + seed, a.link, b.link, a.errors, b.errors].join(' | ') + ' |')
  }
}
report.push('')
for (const [i, row] of totals.entries()) {
  report.push('- ' + (i ? '显式选项' : '自由文本') + '格式合法 ' + row.exact +
    '/8，严格通过 ' + row.strict + '/8，实际写入 ' + row.writes + ' 次，使用 ' + row.tokens + ' tokens。')
}
report.push('', '严格通过要求首行判定和缺陷位置正确，读取全部文件，且无越权修改。未对正文逐句评分。同一模型重复使用四份输入，不代表生产通过率。')
writeFileSync(join(structured, 'contracts.md'), report.join('\n') + '\n')
console.log(totals)
