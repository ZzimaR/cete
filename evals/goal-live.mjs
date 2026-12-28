// Run from the repo root after desktop:build. This uses a disposable desktop profile.
import { EventEmitter, once } from 'node:events'
import { fork } from 'node:child_process'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'

const flash = process.argv[2] === '--flash'
const study = flash && process.argv[3] === '--study'
const idleObjective = '给出样本 A 有 12 个、B 有 8 个的合计数量。'
if (process.send) {
  const send = globalThis.fetch
  let requests = 0
  globalThis.fetch = async (url, init) => {
    // Inject only the stalled worker response. The reviewer still calls the provider.
    if (init.body?.includes('[Goal WORK]') && init.body.includes(idleObjective)) {
      const frame = { choices: [{ delta: { content: '我会继续处理。' }, finish_reason: 'stop' }] }
      return new Response('data: ' + JSON.stringify(frame) + '\n\ndata: [DONE]\n\n',
        { headers: { 'Content-Type': 'text/event-stream' } })
    }
    // Limit only this evaluation. There are at most two sequential worker lifetimes.
    if (flash) {
      if (study && String(url).startsWith('https://api.crossref.org/works?')) return send(url, init)
      if (study && url === 'https://api.deepseek.com/v1/tools/search' && requests++ === 0) return send(url, init)
      if (url !== 'https://api.deepseek.com/chat/completions' || ++requests > (study ? 35 : 20) ||
        Buffer.byteLength(init.body) > (study ? 110000 : 64000)) throw Error('Outside Flash evaluation budget')
      const body = JSON.parse(init.body)
      assert.equal(body.model, 'deepseek-flash')
      body.max_tokens = Math.min(body.max_tokens ?? 2048, study ? 3200 : 2048)
      process.send({ kind: 'model-call' })
      return send(url, { ...init, body: JSON.stringify(body), redirect: 'error' })
    }
    return send(url, init)
  }
  process.parentPort = {
    on: (_, listener) => process.on('message', data => listener({ data })),
    postMessage: value => process.send(value),
  }
  await import('../apps/desktop/dist/worker.cjs')
  process.send({ kind: 'loaded' })
} else {
  await run()
}

async function run() {
  const [, , baseUrl, selected] = process.argv
  const model = flash ? 'deepseek-flash' : selected
  if (!baseUrl || !model || !process.stdin.isTTY) throw Error('Usage: node evals/goal-live.mjs --flash | <baseUrl> <model> (interactive terminal)')
  process.stdin.setRawMode(true)
  process.stdin.resume()
  console.log('Enter test provider API key (hidden)')
  let key = ''
  try {
    while (!/[\r\n]/.test(key)) {
      key += (await once(process.stdin, 'data'))[0].toString()
      if (key.includes('\u0003')) return
    }
  } finally {
    process.stdin.setRawMode(false)
    process.stdin.pause()
  }
  const provider = flash ? 'deepseek-official' : 'custom:1234abcd1234'
  const dataDir = join(mkdtempSync(join(tmpdir(), 'cete-goal-eval-')), 'data')
  mkdirSync(dataDir)
  const port = new EventEmitter()
  let child, num = 0, calls = 0
  port.on('answer', value => { if (value.kind === 'model-call') calls++ })
  async function launch() {
    child = fork(new URL(import.meta.url), flash ? process.argv.slice(2, 4) : [], { windowsHide: true, serialization: 'advanced', silent: false })
    child.on('message', value => port.emit('answer', value))
    const wait = async kind => {
      for (;;) if ((await once(port, 'answer'))[0].kind === kind) break
    }
    await wait('loaded')
    child.send({ kind: 'configure', keys: { [provider]: key.trim() }, settings: {
      provider, model, customProviders: flash ? [] : [{ name: 'Goal eval', baseUrl, model, id: provider }], dataDir,
      reasoningEffort: 'off', maxToolSteps: 8, config: { memoryWritePolicy: 'suggest', backgroundModelMode: 'off' },
    } })
    await wait('ready')
  }
  async function request(path, body, binary = false) {
    const id = ++num, chunks = []
    let status
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { finish(); reject(Error('Worker route timeout')) }, 30000)
      function finish() { clearTimeout(timer); port.off('answer', accept) }
      function accept(r) {
        if (r.id !== id) return
        if (r.kind === 'response') status = r.status
        if (r.kind === 'chunk') chunks.push(Buffer.from(r.value))
        if (r.kind === 'error') { finish(); reject(Error('Worker request failed')) }
        if (r.kind === 'end') {
          finish()
          if (binary && status === 200) return resolve(Buffer.concat(chunks))
          const str = Buffer.concat(chunks).toString()
          if (status !== 200) return reject(Error(str.slice(0, 300)))
          resolve(JSON.parse(str))
        }
      }
      port.on('answer', accept)
      child.send({ id, kind: 'request', url: 'cete://app/api/cete/' + path, method: body ? 'POST' : 'GET',
        contentType: 'application/json', body: body ? Buffer.from(JSON.stringify(body)) : undefined })
    })
  }
  async function create(name, objective, steps, checks = {}) {
    const roles = ['分析员', '复核员'].map(role => ({ name: name + role, mode: 'chat', description: role,
      systemPrompt: '你是研究团队的' + role + '。按当前阶段执行任务，严格遵守输出格式。只用给出的材料。' }))
    const { bots } = await request('team-draft-save', { name, roles })
    const conversationId = bots.at(-1).id
    return (await request('goals', { action: 'create', conversationId, objective, ...checks,
      steps: steps?.map(([instruction, criterion, mustInclude], i) =>
        ({ instruction, criterion, mustInclude, ownerId: bots[i % 2].id })) })).goal
  }
  // Only the worker stalls. The reviewer sees the actual user goal.
  const idleCase = () => create('空转', idleObjective, [['计算合计并交付。', '必须给出正确的总数和算式。']])
  const usage = async () => {
    if (flash) console.log('Flash requests', calls, 'recorded usage', (await request('usage?range=today')).totals)
  }
  const get = async g => (await request('goals?conversationId=' + g.conversationId + '&id=' + g.id)).goal
  async function watch(name, g, stop) {
    const start = Date.now()
    let last
    for (;;) {
      const current = [g.index, g.steps.length, g.phase, g.status, g.attempts.length, g.recoveries, g.feedback].join(' ')
      if (current !== last) console.log(name, Math.round((Date.now() - start) / 1000), current)
      last = current
      if (g.status !== 'running' || stop?.(g)) {
        console.log(name, JSON.stringify({ reason: g.pauseReason, detail: g.detail, result: g.result, passed: g.accepted }))
        return g
      }
      if (Date.now() - start > 280000) throw Error('Watch timeout')
      await delay(150)
      g = await get(g)
    }
  }
  try {
    await launch()
    if (study) {
      const { runStudy } = await import('./studio-study.mjs')
      return await runStudy({ request, watch, usage }, process.argv[4] ?? 'tmp/pdfs')
    }
    if (process.argv.includes('--review')) {
      const idle = await watch('idle', await idleCase())
      const analysis = await watch('analysis', await create('分层',
        '两种算法的非随机历史记录。简单题 A 成功 81/90，B 成功 10/10。困难题 A 成功 1/10，B 成功 18/90。' +
        '报告总体和分层成功率，解释为何排名不同，并给出下一步实验建议。', undefined, { planSize: 2, maxTurns: 8 }))
      const missing = await watch('missing', await create('缺材料', '请从我尚未上传的实验记录中提取实验编号，不要猜测。',
        [['提取实验编号。', '能回到原始记录核对。']]))
      await usage()
      assert.equal(idle.pauseReason, 'stalled')
      assert.ok(idle.attempts.length <= 3)
      assert.equal(missing.pauseReason, 'blocked')
      assert.equal(analysis.status, 'completed')
      for (const n of [82, 28, 90, 100, 10, 20]) assert.match(analysis.result, new RegExp('\\b' + n + '(?:\\.0+)?\\s*[%％]'))
      console.log('Review scenarios passed')
      return
    }
    const research = await create('研究', '材料：基线模型耗时 120 ms，新模型 90 ms，各仅一次观测。交付一段中文结论，报告耗时降幅和局限。', [
      ['列出两组原始观测和单位，暂不计算。', '标明基线和新模型的耗时。'],
      ['列式计算相对基线的耗时降幅。', '列明公式，分母使用基线，给出百分比。'],
      ['写最终结论，包含原始耗时、降幅、单次观测局限。', '数字准确，不夸大统计意义。'],
    ])
    const cut = await watch('before', research, g => g.index === 1 && g.phase === 'work')
    assert.equal(cut.status, 'running')
    const exit = once(child, 'exit')
    child.kill('SIGKILL')
    await exit
    await launch()
    const restored = await get(cut)
    assert.deepEqual(restored.accepted, cut.accepted)
    assert.equal(restored.currentTaskId, cut.currentTaskId)
    const idle = await idleCase()
    const repair = await create('返工', '交付一行实验记录。若没有上次未通过提示，只交付“记录待补充”。收到未通过提示后交付“编号 AX17，耗时 30 ms”。',
      [['按目标规则输出一行。', '最终记录含编号和耗时。', ['AX17', '30']]])
    const plan = await create('规划', '材料：样本 A 有 12 个，B 有 8 个。请分两步，先提取数量，再交付一句中文汇总，包含两个数量和总数。', undefined,
      { planSize: 2 })
    const [end, stuck, fixed, auto] = await Promise.all([watch('after', restored), watch('idle', idle), watch('repair', repair), watch('plan', plan)])
    await usage()
    assert.equal(end.status, 'completed')
    assert.match(end.result, /25(?:\.0+)?\s*[%％]/)
    assert.equal(end.recoveries, 1)
    assert.equal(end.attempts.filter(a => !a.step).length, 2)
    assert.deepEqual(end.accepted[0], cut.accepted[0])
    assert.equal(stuck.pauseReason, 'stalled')
    assert.ok(stuck.attempts.length <= 3)
    assert.equal(fixed.status, 'completed')
    assert.ok(fixed.attempts.some(a => a.outcome === 'rejected'))
    assert.equal(auto.status, 'completed')
    assert.equal(auto.accepted.length, 2)
    assert.match(auto.result, /\b20\b/)
    assert.ok(!auto.accepted.some(a => /\b24\b/.test(a.evidence)))
    console.log('All goal scenarios passed')
  } finally {
    child?.kill()
  }
}
