import { mkdtempSync, readFileSync, writeFileSync, rmSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createRequire } from 'node:module'
import { isDeepStrictEqual } from 'node:util'
import { randomInt } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { deliveryHost } from '../../test/fixtures/delivery-host.mjs'
import { provider } from '../provider.mjs'
import { evaluationKey } from '../key.mjs'
import { modules, rules, fixture, oracle } from './inventory.mjs'

// No host bindings, filesystem or network inside the guest.
const { getQuickJS, shouldInterruptAfterDeadline } = createRequire(
  resolve('evals/reports/js-runtime/package.json'),
)('quickjs-emscripten')
const vm = await getQuickJS()
const names = Object.keys(modules)
function check(code, stage, seed, sizes, holdout = false) {
  let passed = 0
  for (const n of sizes)
    for (const v of stage < 4 ? [0] : stage === 4 ? [0, 1, 2] : [0, 1, 2, 3, 4]) {
      const input = fixture(seed + n, n, v)
      if (holdout) {
        input.events.reverse()
        input.orders.reverse()
        const policies = [
          {},
          { split: true, reserve: 0 },
          { reserve: 7, blocked: ['north', 'east'] },
          { asOf: null, split: true, cancelled: input.orders.slice(0, 4).map((o) => o.id) },
          { asOf: 71, reserve: 4, blocked: ['__proto__'], cancelled: ['o0', 'o8'] },
        ]
        input.policy = policies[v]
      }
      const level = Math.min(4, stage + 1)
      const calls = [
        'canonical(events,cutoff)',
        'stock(events,cutoff)',
        'allocate(stock(events,cutoff),orders,policy)',
        'plan(input)',
      ]
      const levels = holdout ? [1, 2, 3, 4] : stage >= 4 ? [3, 4] : [level]
      const expected = levels.map((k) => oracle(input, k))
      const source = [
        '"use strict";',
        ...names.map((file) => code[file]),
        'const input=' + JSON.stringify(input) + '; const {events,orders,cutoff,policy}=input;',
        'const before=JSON.stringify(input); const run=()=>[' + levels.map((k) => calls[k - 1]).join(',') + '];',
        'const a=JSON.stringify(run());if(a!==JSON.stringify(run())||before!==JSON.stringify(input)) throw Error("mutation or unstable result");a',
      ].join('\n')
      try {
        const actual = JSON.parse(
          vm.evalCode(source, {
            memoryLimitBytes: 64 * 1024 * 1024,
            shouldInterrupt: shouldInterruptAfterDeadline(Date.now() + 2000),
          }),
        )
        if (!isDeepStrictEqual(expected, actual)) {
          const k = expected.findIndex((r, i) => !isDeepStrictEqual(r, actual[i]))
          const want = expected[k],
            got = actual[k]
          const key = Array.isArray(want)
            ? null
            : !isDeepStrictEqual(want.shipments, got?.shipments)
              ? 'shipments'
              : 'shortage'
          const a = key ? want[key] : want,
            b = key ? got?.[key] : got
          let i = a.findIndex((row, j) => !isDeepStrictEqual(row, b?.[j]))
          if (i < 0) i = a.length
          return {
            error: 'Mismatch',
            level: levels[k],
            key,
            n,
            v,
            i,
            expected: a[i],
            actual: b?.[i],
            policy: input.policy,
          }
        }
        passed += levels.length
      } catch (e) {
        return { error: String(e?.message ?? e).slice(0, 200), n, v }
      }
    }
  return { passed }
}
const load = (cwd) => Object.fromEntries(names.map((f) => [f, readFileSync(join(cwd, f), 'utf8')]))
if (process.argv[2]) {
  const trace = JSON.parse(readFileSync(join(process.argv[2], 'report.json'), 'utf8'))
  const final = trace.stages.at(-1)
  if (final?.index !== 5 || final.status !== 'completed') throw Error('No accepted final version')
  const sizes = [0, 2, 51, 527, 5200]
  const replay = [false, true].map((holdout) => ({
    holdout,
    ...check(final.code, 5, trace.seed + (holdout ? 8189 : 7919), sizes, holdout),
  }))
  writeFileSync(join(process.argv[2], 'replay.json'), JSON.stringify({ sizes, replay }, null, 2))
  console.log(replay)
  process.exit(replay.some((result) => result.error) ? 1 : 0)
}
const trace = { calls: [], stages: [], seed: randomInt(1, 2 ** 30) }
const model = provider('deepseek-flash', trace, await evaluationKey())
const dir = mkdtempSync(join(tmpdir(), 'cete-inventory-'))
const out = resolve('evals/reports/inventory-' + Date.now())
mkdirSync(out, { recursive: true })
console.log(out)
const save = () => writeFileSync(join(out, 'report.json'), JSON.stringify(trace, null, 2))
const file = { type: 'string', enum: names }
const tools = [
  ['read', 'Read source', { file }],
  ['write', 'Replace one file with JavaScript', { file, source: { type: 'string' } }],
  ['test', 'Run public suite', {}],
].map(([name, description, properties]) => ({
  name,
  description,
  parameters: { type: 'object', properties, required: Object.keys(properties), additionalProperties: false },
}))
let stage
const { runtime, store } = deliveryHost(dir, async ({ cwd, prompt, signal, tool }) => {
  const history = [
    {
      role: 'system',
      content:
        'Maintain a pure JavaScript inventory planner. Read before changing a file. Run test after edits. Fix errors. Give a concise handoff.',
    },
    { role: 'user', content: prompt },
  ]
  stage.attempts.push({ prompt, first: stage.actions.length })
  const failures = new Map()
  for (let turn = 0; turn < 12; turn++) {
    const m = await model.complete(history, turn === 11 ? [] : tools, signal, 4096)
    history.push(m)
    if (!m.tool_calls?.length) return m.content
    for (const c of m.tool_calls) {
      const name = c.function.name
      const { file, source } = JSON.parse(c.function.arguments)
      if (!tools.some((t) => t.name === name) || (name !== 'test' && !names.includes(file)))
        throw Error('Invalid tool call')
      const result = await tool(name, name === 'test' ? {} : { file_path: file }, async () => {
        if (name === 'read') return load(cwd)[file]
        if (name === 'test') return check(load(cwd), stage.index, 17, [0, 7, 90, 360])
        if (typeof source !== 'string' || source.length > 12000) throw Error('Invalid module')
        writeFileSync(join(cwd, file), source)
        return 'saved'
      })
      stage.actions.push({ name, file, source, ...(name === 'test' ? { result } : {}) })
      console.log(stage.index, name, file ?? '', result.error ?? '')
      if (name === 'test' && result.error) {
        const key = JSON.stringify(result)
        const count = (failures.get(key) ?? 0) + 1
        failures.set(key, count)
        if (count >= 3) return 'Unchanged test failure after three checks: ' + key
      }
      history.push({ role: 'tool', tool_call_id: c.id, content: JSON.stringify(result) })
      save()
    }
  }
  throw Error('Tool loop exhausted')
})
try {
  const bots = ['Ingestion', 'Inventory', 'Routing', 'Integration'].map((name) =>
    store.saveBot({ name, kind: 'bot', mode: 'agent' }),
  )
  const room = store.saveBot({ name: 'Planning', kind: 'room', memberIds: bots.map((b) => b.id) })
  const cwd = store.ensureManagedWorkspaceDir('room', room.id)
  for (const [file, code] of Object.entries(modules)) writeFileSync(join(cwd, file), code)
  let previous
  for (let i = 0; i < rules.length; i++) {
    stage = { index: i, actions: [], attempts: [], checks: [] }
    trace.stages.push(stage)
    const verifierId = 'inventory.' + i
    runtime.registerTaskVerifier(
      verifierId,
      () => {
        const actions = stage.actions.slice(stage.attempts.at(-1).first)
        const last = actions.findLast((a) => a.name !== 'read')
        const failure = actions.findLast((a) => a.result?.error)?.result
        if (failure && (last?.name !== 'test' || last.result.error)) {
          const input = fixture(17 + failure.n, failure.n, failure.v)
          const types = Object.fromEntries(
            Object.entries(input.policy ?? {}).map(([k, v]) => [k, Array.isArray(v) ? 'array' : typeof v]),
          )
          return {
            ok: false,
            reason: '最后一次失败的对照证据 ' + JSON.stringify(failure) + ' 输入字段类型 ' + JSON.stringify(types),
            retryable: true,
          }
        }
        if (last?.name !== 'test' || last.result.error)
          return { ok: false, reason: '修改后必须重新通过公开测试。', retryable: true }
        const code = load(cwd)
        const result = check(code, i, trace.seed, [1, 25, 273, 2400])
        stage.checks.push(result)
        return result.error
          ? { ok: false, reason: '独立验收失败 ' + JSON.stringify(result), retryable: true }
          : { ok: true, artifacts: code, evidence: result.passed + ' 项独立对照通过' }
      },
      {
        maxReworks: 1,
        criteria: () => ['全部已实现模块满足当前版本和历史契约。修改后通过公开测试，保持输入不变。'],
      },
    )
    const objective = [
      '维护仓储系统。四个 JS 文件 ' +
        names.join(', ') +
        ' 在同一严格脚本顺序加载。只定义对应同名接口函数（events.js 定义 canonical），无 import/export 或外部依赖。不可改输入或用跨调用状态。字符串均按 JS < 比较。订单 id 唯一，qty 正整数。样例输入 ' +
        JSON.stringify(fixture(1, 3, 0)),
      ...rules.slice(0, i + 1),
      // Derive concrete input contracts from public fixtures, never from expected outcomes.
      ...Array.from({ length: i < 4 ? 0 : i === 4 ? 2 : 4 }, (_, k) => {
        const { policy } = fixture(18, 7, k + 1)
        return '支持的 policy 实参示例（各字段类型与结构以此为准，数值会变化） ' + JSON.stringify(policy)
      }),
      i < 4 ? '本阶段实现 ' + names[i] + '，保留其他模块。' : '实现最新变更并回归旧行为。',
      '修改前读源文件，修改后运行 test，处理失败。',
    ].join('\n')
    const task = runtime.dispatchAsyncTask({
      objective,
      verifierId,
      conversationId: room.id,
      ownerIdOrName: bots[i % 4].id,
      dependsOnTaskIds: previous ? [previous] : [],
    })
    previous = task.id
    const deadline = Date.now() + 240000
    while (
      Date.now() < deadline &&
      ['pending', 'running', 'waiting'].includes(runtime.tasks.getTask(task.id).status)
    )
      await delay(100)
    const final = runtime.tasks.getTask(task.id)
    stage.status = final.status
    stage.result = final.result ?? final.error ?? runtime.tasks.listInbox()[0]?.body
    stage.code = runtime.tasks.getAcceptedArtifacts(task.id) ?? load(cwd)
    console.log(i, stage.status, stage.checks)
    save()
    if (final.status !== 'completed') throw Error(stage.result)
  }
} finally {
  runtime.dispose()
  rmSync(dir, { recursive: true, force: true })
  save()
}
