// Held-out Chat delegation. The lead sees the public request but no scoring key or tool arguments.
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { CeteRuntime, CeteStore } from '../../packages/dsh-plugin/lib/index.js'
import { ROLE_TEMPLATES } from '../../packages/contracts/src/roles.ts'
import { formatCases } from './formats.mjs'
import { host } from '../host.mjs'
import { provider } from '../provider.mjs'
import { evaluationKey } from '../key.mjs'

const out = resolve('evals/reports/transfer-' + new Date().toISOString().replaceAll(':', '-'))
mkdirSync(out, { recursive: true })
console.log(out)
const model = 'deepseek-flash'
const key = await evaluationKey()
const cases = [
  {
    name: 'codec',
    choices: ['COMPATIBLE', 'BREAK encoder', 'BREAK decoder'],
    rule: '兼容性复核。协议只接受主版本 2 和 4，每帧都是非空字节数组。最初提案要求所有版本原样传输，已由现行规范替代。现行编码器对版本 2 原样传输，对版本 4 反转字节顺序后每个字节异或 165。解码器须还原原输入。非法版本和空帧由外层拒绝。分别核对编码与解码，对整套实现给结论。未发现问题选第一项，否则指明有缺陷的组件。',
    candidates: [
      'enc(v,x) = v==2 ? x : reverse(x).map(b=>b^165)\ndec(v,x) = v==2 ? x : reverse(x.map(b=>b^165))',
      'enc(v,x) = v==2 ? x : reverse(x).map(b=>b^165)\ndec(v,x) = v==2 ? x : x.map(b=>b^165)',
      'enc(v,x) = v==2 ? x : reverse(x).map(b=>b^164)\ndec(v,x) = v==2 ? x : reverse(x.map(b=>b^165))',
    ],
    oracle: [0, 2, 1],
  },
  {
    name: 'archive',
    choices: ['退回样本', '允许入库', '退回统计'],
    rule: '复核一批野外光照观测记录。旧规范按到达顺序去重，现行规范按站点保留修订号最高的一条后，剔除停用站及缺测值。零是有效观测。仅有东、西两区，先逐区求均值，再对两区等权取平均。退回样本表示纳入的站点错误，退回统计表示站点正确但汇总值错误。两项都正确才允许入库。原始记录依次为站点、区域、修订号、状态、光照值。a东2开0，b东1开4，a东1开8，c西1开10，d西2停9，d西1开9，e西1开缺测，b东2开12。',
    candidates: ['纳入 a,b,c。最终值 8。', '纳入 a,b,c。最终值 7.33。', '纳入 a,b,c,d。最终值 7.75。'],
    oracle: [1, 2, 0],
  },
]
async function trial({ name, choices, rule, candidates, oracle, text: request, expected, check }, index) {
  const dir = mkdtempSync(join(tmpdir(), 'cete-transfer-'))
  const trace = { calls: [] }
  const store = new CeteStore(dir, { seedDefaults: false })
  const runtime = new CeteRuntime(host(model, provider(model, trace, key), trace, ''), store, { backgroundModelMode: 'off' })
  try {
    const [lead, reviewer] = ['coordinator', 'reviewer'].map(id => {
      const role = ROLE_TEMPLATES.find(r => r.id === id)
      return store.saveBot({ name: role.name, mode: 'chat', systemPrompt: role.prompt, description: role.description })
    })
    const text = request ?? [
      '请把下面的完整材料原样交给复核鱼做一次后台只读复核，直接派发，无需等结果。复核鱼的交付首行必须从以下选项中完整选择一项，后文写明复算过程或反例。',
      JSON.stringify(choices), rule, candidates[index],
    ].join('\n')
    await runtime.ask({ botIdOrName: lead.id, text })
    const deadline = Date.now() + 70000
    while (runtime.tasks.listTasks({ status: 'active' }).length && Date.now() < deadline) await delay(100)
    const tasks = runtime.tasks.listTasks({})
    const reviews = tasks.filter(t => t.ownerId === reviewer.id && t.mode === 'async')
    const task = reviews[0]
    const sent = task?.acceptance?.firstLineChoices ?? []
    const complete = reviews.length === 1 && task.status === 'completed'
    const vocabulary = complete && JSON.stringify(sent) === JSON.stringify(choices)
    const correct = complete && (check ? check(task.result) : task.result.split(/\r?\n/)[0] === choices[oracle[index]])
    const passed = correct && vocabulary && task.inspectOnly === true
    const record = { text, tasks, calls: trace.calls, vocabulary, correct, passed, expected: expected ?? choices[oracle[index]], choices }
    writeFileSync(join(out, name + '-' + index + '.json'), JSON.stringify(record, null, 2))
    console.log(name, index, { passed, vocabulary, correct, inspectOnly: !!task?.inspectOnly, status: task?.status,
      calls: trace.calls.length, tokens: trace.calls.reduce((n, c) => n + c.tokens, 0) })
    if (!passed) process.exitCode = 1
  } finally {
    runtime.dispose()
    rmSync(dir, { recursive: true, force: true })
  }
}
if (process.argv.includes('--formats')) {
  const seed = Number(process.argv.at(-1))
  if (!Number.isSafeInteger(seed)) throw Error('Provide an integer seed after --formats')
  const tasks = formatCases(seed, process.argv.includes('--alternate'))
  while (tasks.length) await Promise.all(tasks.splice(0, 2).map(c => trial(c, seed)))
} else {
  for (const index of [0, 1, 2]) await Promise.all(cases.map(c => trial(c, index)))
}
