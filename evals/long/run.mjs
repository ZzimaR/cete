import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { randomInt } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { deliveryHost } from '../../test/fixtures/delivery-host.mjs'
import { provider } from '../provider.mjs'
import { evaluationKey } from '../key.mjs'
import { files, schema, specs, sample, reference, retentionBoundary } from './study.mjs'
import { check } from './check.mjs'

const trace = { calls: [], stages: [], seed: randomInt(1, 2**31), validation: [] }
const model = provider('deepseek-flash', trace, await evaluationKey())
const dir = mkdtempSync(join(tmpdir(), 'cete-study-'))
const out = resolve('evals/reports/study-' + new Date().toISOString().replaceAll(':', '-'))
mkdirSync(out, { recursive: true })
console.log(out)
const starter = [
  'SELECT id,uid,ts,kind,cents FROM events WHERE deleted=0',
  'SELECT uid, min(ts) AS start,arm,region FROM assignments WHERE bot=0 GROUP BY uid',
  'SELECT uid,arm,region,0 AS buyer,0 AS retained,0 AS net FROM cohort',
  'SELECT region,arm,count(*) AS n,sum(buyer) AS buyers,sum(retained) AS retained,sum(net) AS net,0 AS rate_bp,0 AS lift_bp FROM outcomes GROUP BY region,arm',
]
const tools = [
  ['read', 'Read one SQL file', { file: { enum: files, type: 'string' } }],
  ['write', 'Replace a SQL file with one SQLite SELECT or WITH query', { file: { enum: files, type: 'string' }, sql: { type: 'string' } }],
  ['test', 'Execute the pipeline through the current stage and compare against public reference data', {}],
].map(([name, description, properties]) => ({ name, description, parameters: { type: 'object', properties, required: Object.keys(properties), additionalProperties: false } }))
let stage
const read = (cwd, name) => readFileSync(join(cwd, name + '.sql'), 'utf8')
const snapshot = (cwd, count) => Object.fromEntries(files.slice(0, count).map(name => [name, read(cwd, name)]))
const { runtime, store } = deliveryHost(dir, async ({ cwd, prompt, signal, tool }) => {
  stage.attempts.push({ firstAction: stage.actions.length })
  const review = stage.name === 'audit'
  const availableTools = review ? tools.filter(t => t.name === 'read') : tools
  const messages = [
    { role: 'system', content: review ? 'You are a read-only reviewer. Follow the requested output format and report defects to the author.' : 'You maintain a SQLite pipeline. Read the existing file before editing. Always run test after edits, fix failures and give a concise handoff. Only use provided tools. Tables are materialized in sequence. Output columns must match names and order. Use config values rather than hardcoded dates.' },
    { role: 'user', content: prompt + (stage.name === 'audit'
      ? '\n最终输出第一行必须是 T=整数 C=整数 LIFT=整数，使用公开样本基点。另起一段解释局限。'
      : '') },
  ]
  for (let i = 0; i < 12; i++) {
    // Reserve a final response within the same budget. Further edits would be untestable.
    const final = i === 11
    if (final) messages.push({ role: 'user', content: '工具预算已用完。请按原要求交付，并如实说明未完成的检查。' })
    const answer = await model.complete(messages, final ? [] : availableTools, signal, 1200)
    if (final && answer.tool_calls?.length) throw new Error('Tool call after budget exhausted')
    messages.push(answer)
    if (!answer.tool_calls?.length) return answer.content
    for (const call of answer.tool_calls) {
      const name = call.function.name
      let args
      try { args = JSON.parse(call.function.arguments) } catch { args = null }
      const { file, sql } = args ?? {}
      const invalid = !args || !availableTools.some(t => t.name === name)
        || (name !== 'test' && !files.includes(file))
        || (name === 'write' && (typeof sql !== 'string' || sql.length > 8000))
      if (invalid) {
        const error = 'Invalid call. Check the tool schema and file enum. No operation performed.'
        stage.actions.push({ name, error })
        messages.push({ role: 'tool', tool_call_id: call.id, content: error })
        continue
      }
      const result = await tool(name, file ? { file_path: file + '.sql' } : {}, async () => {
        if (name === 'read') return read(cwd, file)
        if (name === 'test') {
          const queries = snapshot(cwd, stage.count)
          if (stage.count >= 3) {
            for (const days of stage.days === 14 ? [7, 14] : [7]) {
              const boundary = check(retentionBoundary(days), queries)
              if (boundary.error) return { ...boundary, fixture: retentionBoundary(days) }
              const scale = check(sample(123, 1800, days), queries)
              if (scale.error) return { ...scale, fixture: { days, users: 1800, instructionLimit: 30000000 } }
            }
          }
          return check(sample(51, 80, stage.days), queries)
        }
        writeFileSync(join(cwd, file + '.sql'), sql)
        return 'saved'
      })
      stage.actions.push({ name, file, error: result.error, fixture: result.fixture })
      console.log(stage.name, name, file ?? '', result.error ?? '')
      messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(result) })
    }
  }
  throw new Error('Stage model call limit reached')
})
try {
  const members = ['Data', 'Methods', 'Analysis', 'Review'].map(name => store.saveBot({ name, kind: 'bot', mode: 'agent' }))
  const room = store.saveBot({ name: 'Experiment', kind: 'room', roomMode: 'relay', memberIds: members.map(m => m.id) })
  const cwd = store.ensureManagedWorkspaceDir('room', room.id)
  files.forEach((file, i) => writeFileSync(join(cwd, file + '.sql'), starter[i]))
  let previous
  const summary = reference(sample(51, 80, 14)).report.filter(row => row[0] === 'ALL')
  const t = summary.find(row => row[1] === 'T')
  const c = summary.find(row => row[1] === 'C')
  trace.expected = `T=${t[6]} C=${c[6]} LIFT=${t[7]}`
  trace.passed = false
  for (let i = 0; i < 6; i++) {
    const count = Math.min(i + 1, 4), days = i < 4 ? 7 : 14
    const name = files[i] ?? (i === 4 ? 'revision' : 'audit')
    const baseline = previous ? runtime.tasks.getAcceptedArtifacts(previous) : undefined
    if (previous && !baseline) throw new Error('Missing approved stage snapshot')
    const objective = [
      '随机实验分析。中间表无预建索引。全流程限三千万条 SQLite 虚拟机指令，需处理数千名用户，避免按用户反复全表扫描。时间单位秒，arm 是 C 或 T，config 恰好一行。表结构 ' + JSON.stringify(schema),
      ...specs.slice(0, count).map((s, j) => files[j] + ': ' + s),
      days === 14 ? '变更单优先：观察窗改为14天，retained 改为最后72小时。必须兼容 days=7 时最后24小时的原规则。' : '当前 days=7。',
      i < 4 ? '修复 ' + name + ' 文件并测试。' : i === 4 ? '复查已有文件并实现变更，运行测试。' :
        '独立只读复核所有四份 SQL。报告缺陷，由原作者修复。公开数据实测结果 ' +
        JSON.stringify(check(sample(51, 80, 14), baseline)) + '。给出 ALL 的 T 与 C 转化率和差值（整数基点），解释随访与因果推断局限。首行严格按 T=整数 C=整数 LIFT=整数 格式写基点，不用千位分隔符。',
    ].join('\n')
    stage = { name, days, count, actions: [], attempts: [] }
    trace.stages.push(stage)
    const verifierId = 'study.' + name
    const current = stage
    runtime.registerTaskVerifier(verifierId, ({ result }) => {
      const queries = snapshot(cwd, count)
      const actions = current.actions.slice(current.attempts.at(-1).firstAction)
      const reject = (reason, retryable = true) => ({ ok: false, reason, retryable })
      if (i === 5) {
        trace.observed = result.split('\n')[0].trim()
        if (JSON.stringify(queries) !== JSON.stringify(baseline)) return reject('复核期间交付物已改变。', false)
        const inspected = new Set(actions.filter(a => a.name === 'read' && !a.error).map(a => a.file))
        if (!files.every(file => inspected.has(file))) return reject('复核未覆盖全部交付物。')
      } else {
        const last = actions.findLast(a => a.name !== 'read')
        if (last?.name !== 'test' || last.error) return reject('最后一次编辑后缺少通过的公开测试。')
      }
      const checks = []
      for (const window of days === 14 ? [7, 14] : [7]) {
        for (const size of [1, 137, 2400]) {
          const verdict = check(sample(trace.seed + size, size, window), queries)
          const entry = { name, attempt: current.attempts.length, window, size, ...verdict }
          checks.push(entry)
          trace.validation.push(entry)
          console.log('hidden', name, window, size, verdict.error ?? verdict.counts)
        }
      }
      if (checks.some(r => r.error)) return reject('独立数据验收失败，未发布。')
      if (i === 5 && trace.observed !== trace.expected) return reject('报告首行未满足数值和格式要求。')
      return { ok: true, artifacts: queries, evidence: `${checks.length} 组独立数据逐行核对通过` }
    }, {
      maxReworks: 1,
      criteria: () => [
        `按约定的列名、列序和每行数据验收 ${files.slice(0, count).join('、')}。`,
        days === 14 ? '同时兼容七天和十四天观察窗。' : '七天观察窗，留存按最后二十四小时计算。',
        i === 5 ? '逐份读取已验收文件，禁止修改，按指定格式报告。' : '最后一次修改后运行并通过公开测试。',
      ],
    })
    const { id } = runtime.dispatchAsyncTask({ verifierId, inspectOnly: i === 5, conversationId: room.id, ownerIdOrName: members[[0,1,2,2,1,3][i]].id, objective, dependsOnTaskIds: previous ? [previous] : [] })
    previous = id
    const deadline = Date.now() + 180000
    let task
    while (Date.now() < deadline) {
      task = runtime.tasks.getTask(id)
      if (['completed','failed','paused','cancelled'].includes(task.status)) break
      await delay(200)
    }
    stage.status = task.status
    stage.result = task.result
    stage.pauseReason = task.pauseReason
    stage.acceptance = task.acceptance
    const queries = task.status === 'completed' ? runtime.tasks.getAcceptedArtifacts(id) : snapshot(cwd, count)
    if (!queries) throw new Error('Completion without a durable snapshot')
    writeFileSync(join(out, 'stage-' + name + '.json'), JSON.stringify({ ...stage, queries }, null, 2))
    if (task.status !== 'completed') {
      const feedback = runtime.tasks.listInbox().find(n => n.taskId === id)?.body
      throw new Error(feedback || task.error || task.status)
    }
    if (i === 5) {
      for (const file of files) writeFileSync(join(out, file + '.sql'), queries[file])
    }
  }
  trace.passed = true
} finally {
  runtime.dispose()
  rmSync(dir, { recursive: true, force: true })
  trace.tokens = trace.calls.reduce((n, c) => n + c.tokens, 0)
  writeFileSync(join(out, 'report.json'), JSON.stringify(trace, null, 2))
  console.log(trace.passed, trace.calls.length, trace.tokens)
}
