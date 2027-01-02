// Run from the repo root after desktop:build. This uses a disposable desktop profile.
import { EventEmitter, once } from 'node:events'
import { fork } from 'node:child_process'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'

if (process.send) {
  const send = globalThis.fetch
  let requests = 0, searches = 0, crossref = 0
  globalThis.fetch = async (url, init) => {
    // Only the two report runs and their explicit search requests may use the network.
    if (String(url).startsWith('https://api.crossref.org/works?') && ++crossref === 1) return send(url, init)
    if (url === 'https://api.deepseek.com/v1/tools/search' && ++searches === 1) return send(url, init)
    if (url !== 'https://api.deepseek.com/chat/completions' || ++requests > 34 ||
      Buffer.byteLength(init.body) > 110000) throw Error('Outside Flash evaluation budget')
    const body = JSON.parse(init.body)
    assert.equal(body.model, 'deepseek-flash')
    body.max_tokens = Math.min(body.max_tokens ?? 2048, 3200)
    process.send({ kind: 'model-call' })
    return send(url, { ...init, body: JSON.stringify(body), redirect: 'error' })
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
  if (process.argv[2] !== '--flash' || process.argv[3] !== '--study' || !process.stdin.isTTY) {
    throw Error('Usage: node evals/studio-live.mjs --flash --study [pdf-directory] (interactive terminal)')
  }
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
  const provider = 'deepseek-official'
  const dataDir = join(mkdtempSync(join(tmpdir(), 'cete-studio-eval-')), 'data')
  mkdirSync(dataDir)
  const port = new EventEmitter()
  let child, num = 0, calls = 0
  port.on('answer', value => { if (value.kind === 'model-call') calls++ })
  async function launch() {
    child = fork(new URL(import.meta.url), [], { windowsHide: true, serialization: 'advanced', silent: false })
    child.on('message', value => port.emit('answer', value))
    const wait = async kind => {
      for (;;) if ((await once(port, 'answer'))[0].kind === kind) break
    }
    await wait('loaded')
    child.send({ kind: 'configure', keys: { [provider]: key.trim() }, settings: {
      provider, model: 'deepseek-flash', customProviders: [], dataDir,
      reasoningEffort: 'off', maxToolSteps: 8, config: { memoryWritePolicy: 'local', backgroundModelMode: 'off' },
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
  const usage = async () => {
    console.log('Flash requests', calls, 'recorded usage', (await request('usage?range=today')).totals)
  }
  const get = async g => (await request('studio-runs?conversationId=' + g.conversationId + '&id=' + g.id)).run
  async function watch(name, g) {
    const start = Date.now()
    let last
    for (;;) {
      const current = [g.index, g.steps.length, g.phase, g.status, g.attempts.length, g.recoveries, g.feedback].join(' ')
      if (current !== last) console.log(name, Math.round((Date.now() - start) / 1000), current)
      last = current
      if (g.status !== 'running') {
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
    const { runStudy } = await import('./studio-study.mjs')
    return await runStudy({ request, watch, usage }, process.argv[4] ?? 'tmp/pdfs')
  } finally {
    child?.kill()
  }
}
