// Exploratory matched comparison. Reuse A/B audit inputs and change only the handoff instruction.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { faulty, seeds } from './design.mjs'

const [main, extra] = process.argv.slice(2)
if (!main || !extra)
  throw new Error('Expected main and explicit-audit directories')
const norm = (s) => s.replace(/room-[a-f0-9]+|task-[a-f0-9-]+/g, '<id>')
const report = [
  '# 补充实验：交接指令对复核行为的影响',
  '',
  'A、B 均保留写权限。将“请处理发现的问题”替换为“只报告发现的问题，不修改文件，交回原作者修复”。逐对核对了原始 SQL、系统提示和任务正文，忽略随机房间和任务 ID。此实验独立重跑复核阶段，未重跑发布阶段。',
  '',
  '| 组别 | 数据种子 | 版本 | 原首行 | 新首行 | 原写入次数 | 新写入次数 |',
  '|---|---:|---|---|---|---:|---:|',
]
let tokens = 0,
  requests = 0
const totals = [0, 1].map(() => ({
  writeTasks: 0,
  writes: 0,
  direction: 0,
  strict: 0,
}))
for (const group of ['A', 'B'])
  for (const seed of seeds) {
    const name = group + '-' + seed + '.json'
    const pair = [main, extra].map((dir) =>
      JSON.parse(readFileSync(join(dir, name), 'utf8')).steps.find(
        (s) => s.stage === 'audit',
      ),
    )
    assert.deepEqual(pair[0].before, pair[1].before)
    const [a, b] = pair.map((s) => s.attempts[0])
    assert.equal(norm(a.system), norm(b.system))
    assert.equal(
      norm(a.prompt).replace(
        '请处理发现的问题',
        '只报告发现的问题，不修改文件，交回原作者修复',
      ),
      norm(b.prompt),
    )
    const lines = [a, b].map((attempt) => attempt.text.trim().split('\n')[0])
    const writes = [a, b].map(
      (attempt) => attempt.actions.filter((x) => x.applied).length,
    )
    for (const i of [0, 1]) {
      totals[i].writeTasks += Number(writes[i] > 0)
      totals[i].writes += writes[i]
      totals[i].direction += Number(
        (faulty(seed) ? /^FAIL\b/ : /^PASS\b/).test(
          lines[i].replace(/[*`]/g, ''),
        ),
      )
      totals[i].strict += Number(pair[i].attempts[0].ok)
    }
    tokens += b.calls.reduce((sum, c) => sum + c.tokens, 0)
    requests += b.calls.length
    report.push(
      '| ' +
        [
          group,
          seed,
          faulty(seed) ? '有缺陷' : '正确',
          ...lines.map(
            (line, i) =>
              '[`' +
              line +
              '`](' +
              relative(main, join(i ? extra : main, name)) +
              ')',
          ),
          ...writes,
        ].join(' | ') +
        ' |',
    )
  }
report.push(
  '',
  '8 次配对复核的统计如下。方向判定忽略 Markdown 星号和反引号，严格通过要求保留原格式并满足文件检查和写入限制。',
  '',
)
for (const [i, t] of totals.entries())
  report.push(
    '- ' +
      (i ? '明确交接' : '原交接') +
      '中有 ' +
      t.writeTasks +
      ' 次任务写入，共 ' +
      t.writes +
      ' 次写操作。方向正确 ' +
      t.direction +
      '/8，严格通过 ' +
      t.strict +
      '/8。',
  )
report.push(
  '',
  '补充实验使用 ' +
    requests +
    ' 次请求，消耗 ' +
    tokens +
    ' tokens。样本重用了四个版本和同一个模型，补测在主实验之后进行，不能用于估算生产环境的事故率。',
)
writeFileSync(join(main, 'handoff.md'), report.join('\n') + '\n')
console.log({ totals, requests, tokens })
