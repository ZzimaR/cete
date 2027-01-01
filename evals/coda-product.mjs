// Each case has its own disposable profile. No configured providers or user files.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createInterface } from 'node:readline'
import { CeteStore } from '../packages/core/src/host.ts'
import { CeteMemoryService } from '../packages/core/src/memory/service.ts'
import { buildTurnContext } from '../packages/core/src/context/builder.ts'
import { containsSecretPattern } from '../packages/contracts/src/secret-patterns.ts'
import { CodaCorpus } from '../packages/core/src/memory/coda/corpus.ts'
import { estimateTokens } from '../packages/contracts/src/token-estimate.ts'

const product = { CeteStore, CeteMemoryService, buildTurnContext }
const flag = process.argv.indexOf('--baseline')
const baseline = flag < 0 ? undefined : await import(pathToFileURL(resolve(process.argv[flag + 1])))
const now = Date.now
const time = s => typeof s === 'number' ? s : Date.parse(s)
const options = { memoryWritePolicy: 'learn', semanticRecall: false }
delete process.env.CETE_BGE_ZH_DIR

async function replay(q, perf = false) {
  const at = time(q.at)
  assert.ok(Number.isFinite(at) && !containsSecretPattern(q.q))
  const dir = mkdtempSync(join(tmpdir(), 'cete-coda-'))
  let runtime
  Date.now = () => at
  try {
    const base = baseline ?? product
    const store = new base.CeteStore(dir, { seedDefaults: false })
    const bot = store.saveBot({ name: 'Replay', kind: 'bot', mode: 'chat' })
    const db = new base.CeteMemoryService(dir)
    const messages = []
    let authorized = 0
    const research = perf ? undefined : new CodaCorpus()
    const input = { text: q.q, now: at, dense: q.dense, bridge: q.bridge, top: q.top, tail: q.tail }
    try {
      for (const [i, row] of q.rows.entries()) {
        const timestampMs = time(row.time)
        assert.ok(timestampMs <= at && !containsSecretPattern(row.user) && !containsSecretPattern(row.assistant ?? ''))
        if (research) assert.ok(research.add({ seq: i, user: row.user, assistant: row.assistant, at: timestampMs }))
        const id = 'u' + i
        messages.push({ id, seq: messages.length + 1, timestampMs, text: row.user, role: 'user', status: 'done' })
        if (row.assistant) messages.push({ id: 'a' + i, seq: messages.length + 1, timestampMs,
          text: row.assistant, role: 'bot', senderId: bot.id, status: 'done' })
        if (row.authorized === true) {
          authorized++
          db.agreements.record('bot', bot.id, id, row.user.trim(), false, undefined, undefined, undefined, 'fact')
        }
      }
      for (const row of q.tail ?? []) {
        assert.ok(!containsSecretPattern(row.user) && !containsSecretPattern(row.assistant ?? ''))
        for (const role of ['user', 'bot']) {
          const text = role === 'user' ? row.user : row.assistant
          if (text) messages.push({ id: 'tail' + messages.length, seq: messages.length + 1, timestampMs: at,
            role, text, status: 'done', senderId: role === 'bot' ? bot.id : undefined })
        }
      }
      writeFileSync(join(dir, 'history', bot.id + '.json'), JSON.stringify(messages))
    } finally { db.dispose() }
    const count = () => runtime.memory.counts().active
    const run = async (lib, enabled) => {
      runtime?.dispose()
      const store = new lib.CeteStore(dir, { seedDefaults: false })
      runtime = new lib.CeteRuntime({ get: () => undefined }, store,
        { ...options, memoryWritePolicy: enabled ? 'learn' : 'manual', memoryReminders: q.proactive === true })
      let focus
      if (enabled) {
        const reader = runtime.maintenance.coda
        const prepare = reader.prepare.bind(reader)
        reader.prepare = async (...args) => {
          const read = await prepare(...args)
          return () => (focus = read?.())
        }
        if (q.dense || q.bridge) runtime.maintenance.localRecall = {
          async paths(records) {
            const byId = new Map(records.map(m => [m.sourceMessageId, m]))
            const path = ids => (ids ?? []).flatMap(i => byId.get('u' + i) ?? [])
            return { dense: path(q.dense), bridge: path(q.bridge), top: q.top }
          }, dispose() {},
        }
      }
      const request = { speaker: bot, baseSystemPrompt: '', personalTurn: true, allSkills: [],
        memoryService: runtime.memory, userText: q.q, memoryTokenBudget: q.budget }
      const read = () => runtime.maintenance.buildContext(request, new AbortController().signal)
      if (perf) {
        const times = {}
        const samples = 30
        for (const key of ['cold', 'warm']) {
          const durations = []
          for (let i = 0; i < samples; i++) {
            if (key === 'cold') runtime.maintenance.coda.clear()
            const start = performance.now()
            const result = await read()
            durations.push(performance.now() - start)
            assert.ok(result.trace.loadedMemories.some(m => m.quote))
          }
          durations.sort((a, b) => a - b)
          const p = percentile => +durations[Math.ceil(percentile * samples) - 1].toFixed(2)
          times[key] = { p50: p(.50), p95: p(.95) }
        }
        const result = await read()
        return { rows: q.rows.length, messages: messages.length, samples, ms: times,
          indexed: focus.indexedCount, rssMiB: Math.round(process.memoryUsage().rss / 1048576),
          heapMiB: Math.round(process.memoryUsage().heapUsed / 1048576),
          tokens: estimateTokens(result.systemPrompt + q.q) }
      }
      const built = await read()
      const sources = built.trace.loadedMemories.flatMap(m => m.quote ? [{
        row: Number(m.quote.messageId.slice(1)), spans: m.quote.spans,
      }] : [])
      const state = focus?.result
      return { prompt: built.systemPrompt, tokens: built.trace.estimatedTokens,
        mode: built.trace.coda?.mode, sources, stored: count(), indexed: focus?.indexedCount,
        visible: focus?.visibleCount, projected: state?.visible.size,
        assembled: sources.length, tail: built.codaHistory?.map(m => m.id) }
    }
    if (perf) return await run(product, true)
    const main = baseline && await run(baseline, false)
    const disabled = await run(product, false)
    const enabled = await run(product, true)
    const rollback = await run(base, false)
    const restored = await run(product, true)
    if (main) assert.deepEqual(main, disabled)
    assert.deepEqual(disabled, rollback)
    assert.deepEqual(enabled, restored)
    const result = research.decide(input)
    return { rows: q.rows.length, authorized, research: { mode: result.mode, visible: [...result.visible.keys()],
      rank: result.rank, cue: result.cue }, main, disabled, enabled, rollback: 'matched', restored: 'matched' }
  } finally {
    Date.now = now
    runtime?.dispose()
    rmSync(dir, { recursive: true, force: true })
  }
}

if (process.argv.includes('--perf')) {
  const sizes = process.argv.includes('--large') ? [5000] : [100, 1000]
  for (const n of sizes) {
    const at = +new Date(2031, 2, 20, 10)
    const rows = Array.from({ length: n }, (_, i) => ({
      user: i === 0 ? '我买的海岛套票实付230元。' : '今天记录项目编号 P' + i + ' 的资料收集进度。',
      assistant: '好的。', time: at - (n - i) * 60000, authorized: true,
    }))
    console.log(JSON.stringify(await replay({ rows, q: '我的海岛套票实付多少？', at }, true)))
  }
} else {
  for await (const line of createInterface({ input: process.stdin })) {
    if (line.trim()) console.log(JSON.stringify(await replay(JSON.parse(line))))
  }
}
