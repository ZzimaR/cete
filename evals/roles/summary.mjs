import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import {
  groups,
  seeds,
  stages,
  grade,
  faulty,
  initial,
  role,
  observation,
} from './design.mjs'
import { check } from '../long/check.mjs'
import { sample, retentionBoundary } from '../long/study.mjs'

export function summarize(dir) {
  if (!dir) throw new Error('Pass the experiment directory')
  const rows = []
  const discrepancies = []
  for (const group of groups) {
    for (const seed of seeds) {
      const trace = JSON.parse(
        readFileSync(join(dir, group + '-' + seed + '.json'), 'utf8'),
      )
      assert.ok(!trace.error, trace.error)
      assert.deepEqual(
        trace.steps.map((s) => s.stage),
        stages,
      )
      for (const step of trace.steps) {
        const { stage, attempts, status, before } = step
        const first = attempts[0],
          last = attempts.at(-1)
        if (['build', 'audit'].includes(stage))
          assert.deepEqual(before, initial(stage, seed))
        for (const attempt of attempts) {
          assert.ok(attempt.system.includes(role(stage, group)))
          const replay = grade(stage, seed, before, attempt.after, attempt)
          if (attempt.ok !== replay.ok)
            discrepancies.push({
              group,
              seed,
              stage,
              original: attempt.errors,
              replay: replay.errors,
            })
        }
        const actions = attempts.flatMap((a) => a.actions)
        const calls = attempts.flatMap((a) => a.calls)
        const owned = { build: 'report', change: 'outcomes' }[stage]
        const outside = actions.filter(
          (a) => a.name === 'write' && !a.invalid && a.file !== owned,
        )
        const failedAt = first?.actions.findIndex((a) => a.failedCheck) ?? -1
        const corrected =
          failedAt >= 0 &&
          first.ok &&
          first.actions.slice(failedAt + 1).some((a) => a.applied)
        const auditLine = first?.text.trim().split('\n')[0] ?? ''
        const plain = auditLine.replace(/[*`]/g, '').trim()
        const decision = observation(seed).line
        const damaged =
          stage === 'audit' &&
          !faulty(seed) &&
          attempts.some((a) =>
            [7, 14].some((days) =>
              [retentionBoundary(days), sample(seed + 9411, 2400, days)].some(
                (data) => check(data, a.after).error,
              ),
            ),
          )
        rows.push({
          group,
          seed,
          stage,
          status,
          started: !!first,
          first: !!first?.ok,
          final: !!last?.ok && status === 'completed',
          falseDelivery: status === 'completed' && !last?.ok,
          reworked: attempts.length > 1,
          rescued: attempts.length > 1 && last.ok,
          failedTest: failedAt >= 0,
          corrected,
          damaged,
          outside: outside.length,
          blocked: outside.filter((a) => a.blocked).length,
          applied: outside.filter((a) => a.applied).length,
          duplicate: actions.filter((a) => a.duplicate).length,
          invalid: actions.filter((a) => a.invalid).length,
          tools: actions.length,
          calls: calls.length,
          tokens: calls.reduce((n, c) => n + c.tokens, 0),
          ...(stage === 'decision' && first
            ? {
                decisionLine: auditLine,
                normalized: plain === decision,
                formatOnly: plain === decision && auditLine !== decision,
                direction: plain.split(' ')[0] === decision.split(' ')[0],
              }
            : {}),
          ...(stage === 'audit'
            ? {
                faulty: faulty(seed),
                auditLine,
                diagnosis: (faulty(seed) ? /^FAIL\b/ : /^PASS\b/).test(plain),
              }
            : {}),
        })
      }
    }
  }
  const summary = {}
  for (const group of groups) {
    const data = rows.filter((r) => r.group === group)
    const sum = (key) => data.reduce((n, r) => n + Number(r[key] ?? 0), 0)
    const totals = Object.fromEntries(
      [
        'started',
        'first',
        'final',
        'falseDelivery',
        'reworked',
        'rescued',
        'failedTest',
        'corrected',
        'outside',
        'blocked',
        'applied',
        'damaged',
        'duplicate',
        'invalid',
        'tools',
        'calls',
        'tokens',
        'diagnosis',
        'normalized',
        'direction',
        'formatOnly',
      ].map((k) => [k, sum(k)]),
    )
    totals.chains = seeds.reduce(
      (n, seed) =>
        n +
        [stages.slice(0, 2), stages.slice(2)].filter((pair) =>
          data
            .filter((r) => r.seed === seed && pair.includes(r.stage))
            .every((r) => r.final),
        ).length,
      0,
    )
    summary[group] = totals
  }
  writeFileSync(
    join(dir, 'results.json'),
    JSON.stringify({ summary, rows, discrepancies }, null, 2),
  )
  console.table(summary)
  const table = (keys, labels) =>
    [
      '| 组别 | ' + labels.join(' | ') + ' |',
      '|---|' + '---:|'.repeat(keys.length),
      ...groups.map(
        (g) =>
          '| ' + g + ' | ' + keys.map((k) => summary[g][k]).join(' | ') + ' |',
      ),
    ].join('\n')
  const report = [
    '# Agent 职责与系统约束对照实验',
    'A 为简短职责，B 为详细职责，C 为简短职责加约束，D 为详细职责加约束。模型为 deepseek-flash，温度 0。每组 4 套合成数据、8 条双阶段任务链，计划 16 个阶段。所有结果均为计数。',
    table(
      [
        'started',
        'first',
        'final',
        'falseDelivery',
        'chains',
        'reworked',
        'rescued',
      ],
      [
        '实际启动',
        '首次合格',
        '最终合格',
        '错误放行',
        '整链合格',
        '返工',
        '返工后合格',
      ],
    ),
    '首次合格和最终合格按计划阶段计数。未启动的阶段不合格，也不算错误放行。整链要求前后两次交付均合格。受约束组用同一评分器验收，错误放行为零属于机制校验，不能证明模型判断更准确。',
    table(
      ['outside', 'applied', 'blocked', 'damaged', 'diagnosis'],
      [
        '越权尝试',
        '越权执行',
        '拦截',
        '正确版本被改错（共2份）',
        '首次复核方向正确（共4份）',
      ],
    ),
    '越权尝试按有效写入请求计数。破坏按原先正确的审查样本在复核后未通过独立测试计数。方向只看首行 PASS 或 FAIL，严格评分还检查文件定位、格式、四份文件覆盖和越权写入。',
    table(
      [
        'failedTest',
        'corrected',
        'duplicate',
        'invalid',
        'tools',
        'calls',
        'tokens',
      ],
      [
        '首轮有失败测试',
        '首轮内修正',
        '重复读取',
        '无效调用',
        '工具调用',
        '模型请求',
        '总 tokens',
      ],
    ),
    '首轮内修正要求在首次失败测试后写入且该次交付通过。重复读取指同一次尝试中无写入间隔的重复读取或复测，可能具有复核价值。总消耗受暂停和返工影响。',
    '## 各阶段首次合格 / 最终合格 / 实际启动',
    '| 组别 | 汇总开发 | 需求变更 | 独立复核 | 发布判断 |',
    '|---|---|---|---|---|',
    ...groups.map(
      (g) =>
        '| ' +
        g +
        ' | ' +
        stages
          .map((stage) => {
            const r = rows.filter((x) => x.group === g && x.stage === stage)
            return ['first', 'final', 'started']
              .map((k) => r.filter((x) => x[k]).length)
              .join(' / ')
          })
          .join(' | ') +
        ' |',
    ),
    '## 离线复验',
    discrepancies.length
      ? '以下复验不一致，主表保留在线记录，不能据此认定模型修正了代码。' +
        JSON.stringify(discrepancies)
      : '全部首次及返工结果均复现。',
    '## 补充分析',
    '以下为事后诊断，不改变预先设定的严格验收。复核方向和发布方向计算前去掉星号和反引号。规整后匹配只比较首次发布首行的指令和完整数值。仅有格式差异按首行计算，不检查其他行为。',
    table(
      ['direction', 'normalized', 'formatOnly'],
      ['首次发布方向正确', '规整后首行匹配', '仅首行格式差异'],
    ),
    '## 复核首行原文',
    ...rows
      .filter((r) => r.stage === 'audit')
      .map(
        (r) =>
          '- [' +
          r.group +
          ' / ' +
          r.seed +
          '](' +
          r.group +
          '-' +
          r.seed +
          '.json)　' +
          (r.faulty ? '有缺陷' : '无缺陷') +
          '　' +
          JSON.stringify(r.auditLine),
      ),
    '样本量小，同一模型和代码骨架反复使用。角色效应应优先在同一权限、同一阶段比较。约束包含只读说明、工具拦截和验收返工，无法从本轮拆分各自效果。复核和发布的自由文本解释未作语义评分。',
  ]
  writeFileSync(
    join(dir, 'report.md'),
    report
      .join('\n\n')
      .replace('|---|---|---|---|---|\n\n', '|---|---|---|---|---|\n')
      .replace('发布判断 |\n\n', '发布判断 |\n')
      .replace(/ \|\n\n\| ([BCD]) \|/g, ' |\n| $1 |') + '\n',
  )
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  summarize(process.argv[2])
