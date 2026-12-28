// Live Chat review of a synthetic, versioned ledger. Only the upstream import is seeded.
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { CeteStore, CeteRuntime } from '../../packages/dsh-plugin/lib/index.js'
import { evaluationKey } from '../key.mjs'
import { provider } from '../provider.mjs'
import { sample, reference } from './study.mjs'

const seed = Number(process.argv[2] ?? 301)
const trace = { seed, calls: [], reads: [], usage: [] }
const out = resolve('evals/reports/review-' + Date.now())
mkdirSync(out, { recursive: true })
console.log(out)
const rows = [],
  targets = process.argv[3]?.split(',').map(Number) ?? [23, 134, 263],
  expected = []
for (let site = 0; site < 300; site++) {
  const data = sample(seed + site, 120 + (site % 31), 14)
  for (const days of [7, 14]) {
    data.config[0][1] = days
    const ref = reference(data).report
    const [t, c] = ['T', 'C'].map((arm) => ref.find(([region, a]) => region === 'ALL' && a === arm))
    const key = 'SITE-' + String(site).padStart(3, '0')
    rows.push([key, days, t[2], t[3], t[4], t[5], t[6], c[2], c[3], c[4], c[5], c[6], t[7]].join('|'))
    if (days === 14 && targets.includes(site)) expected.push([key, t[2], t[3], c[2], c[3], t[7]].join('|'))
  }
}
if (expected.length !== 3) throw Error('Supply three distinct site numbers in [0,299]')
const ledger = [
  '多中心实验归档。字段为 site|days|T人数|T转化|T留存|T净额|T率bp|C人数|C转化|C留存|C净额|C率bp|差值bp',
  ...rows,
].join('\n')
trace.expected = expected
trace.chars = ledger.length
writeFileSync(join(out, 'ledger.txt'), ledger)
const model = 'deepseek-flash'
const llm = provider(model, trace, await evaluationKey())
llm.resolveModelInfo = async () => ({ context: { contextWindow: 24000 } })
const original = llm.stream
llm.stream = async function* (opts) {
  if (trace.calls.length >= 14) throw Error('Evaluation request budget exhausted')
  trace.usage.push(opts.messages.map((m) => [m.role, m.content[0]?.text?.length]))
  for await (const part of original(opts)) {
    if (part.block?.type === 'tool-call') {
      trace.reads.push(part.block.arguments)
      console.log(part.block.arguments)
    }
    yield part
  }
}
const services = { agentDefaultModel: { currentSelection: () => ({ provider: 'eval', model }) }, llm }
const dir = mkdtempSync(join(tmpdir(), 'cete-review-'))
const store = new CeteStore(dir, { seedDefaults: false })
const rt = new CeteRuntime({ get: (k) => services[k] }, store, { backgroundModelMode: 'off' })
try {
  const owner = store.saveBot({
    kind: 'bot',
    mode: 'chat',
    name: 'Research QA',
    systemPrompt: '独立复核实验数据，按原始记录核对，证据不足时不得猜测。',
  })
  const input = rt.tasks.createTask({
    requesterId: 'user',
    requesterName: 'User',
    ownerId: owner.id,
    ownerName: owner.name,
    conversationId: owner.id,
    objective: '归档各中心两套观察窗',
    mode: 'async',
  })
  rt.tasks.markCompleted(input.id, ledger)
  const task = rt.dispatchAsyncTask({
    ownerIdOrName: owner.id,
    dependsOnTaskIds: [input.id],
    inspectOnly: true,
    objective:
      '审查前置任务的多中心实验台账，提取 ' +
      expected.map((x) => x.split('|')[0]).join('、') +
      ' 的14天结果。7天是旧口径。按给出的中心顺序交付三行，每行严格使用 site|T人数|T转化|C人数|C转化|差值bp，保留原始整数和符号（正数不用加号），不加标题或围栏。核对差值是否等于两组取整后转化率之差。仅需核实指定中心，不能用相邻中心替代。',
  })
  const deadline = Date.now() + 150000
  while (Date.now() < deadline && ['pending', 'running', 'waiting'].includes(rt.tasks.getTask(task.id).status))
    await delay(100)
  const final = rt.tasks.getTask(task.id)
  trace.actual = final.result ?? final.error ?? final.status
  trace.pass = trace.actual.trim() === expected.join('\n')
  console.log(trace.actual, expected, trace.pass)
  if (!trace.pass) process.exitCode = 1
} finally {
  writeFileSync(join(out, 'report.json'), JSON.stringify(trace, null, 2))
  rt.dispose()
  rmSync(dir, { recursive: true, force: true })
}
