// Temporary research plugin for a dedicated DSH process. No tools or local chat sources.
// Requires an explicit digest, a per-batch call limit and an estimated cost ceiling.
import { createHash } from 'node:crypto'
import { readFileSync, existsSync, appendFileSync } from 'node:fs'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
export const name = 'cete-beta-research'
export const inject = ['llm']
const sha = (s) => createHash('sha256').update(s).digest('hex')
export function apply(ctx) {
  const { CETE_JOB: job, CETE_FIELD: dir, CETE_SHA: expected, CETE_LIMIT, CETE_USD } = process.env
  if (
    !dir ||
    !expected ||
    !job ||
    !/^(oracle|s|zh|handoff|lexical|allocation|sealed|natural[0-4])\.(read|judge)$/.test(job)
  )
    return
  const file = resolve(dir, job)
  const lines = (path) =>
    existsSync(path) ? readFileSync(path, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : []
  const log = (ext, data) => appendFileSync(file + '.' + ext, JSON.stringify(data) + '\n')
  const run = async () => {
    assert.equal(sha(readFileSync(file)), expected)
    const tasks = lines(file)
    assert.equal(tasks.length, Number(CETE_LIMIT))
    assert.equal(tasks.length, new Set(tasks.map((t) => t.key)).size)
    const api = ctx.get('llm')
    assert.ok(api.listProviders().some((p) => p.id === 'deepseek-account'))
    const cost = ([input, output]) => 3 * input + 12 * output
    const cap = Math.floor(Number(CETE_USD) * 1e7)
    const prior = lines(file + '.out'),
      started = lines(file + '.sent')
    const done = new Set(prior.map((r) => r.key))
    assert.equal(started.length, done.size)
    assert.equal(prior.length, done.size)
    assert.ok(started.every((r) => done.has(r.key)))
    let wire = lines(file + '.wire').length,
      sent = started.length,
      pos = 0
    assert.equal(wire, sent)
    let reserved = prior.reduce((s, r) => s + cost(r.usage), 0)
    const upper = tasks.reduce((s, r) => s + cost([r.tokens + 128, r.max]), 0)
    assert.ok(upper <= cap)
    const todo = tasks.filter((r) => !done.has(r.key))
    assert.equal(todo.length + done.size, tasks.length)
    const allowed =
      job === 'handoff.read'
        ? [64]
        : job.startsWith('natural')
          ? job.endsWith('.judge')
            ? [200, 250, 300, 500]
            : [500]
          : /^(s|oracle)\./.test(job)
            ? [job.endsWith('.judge') ? 12 : 256]
            : [700]
    for (const r of todo) {
      assert.ok(r.key === sha(r.text) && r.tokens > 0 && r.tokens <= 10000 && allowed.includes(r.max))
      assert.ok(!/(?:[a-z]:[\\/]Users|-----BEGIN|Bearer\s+\S{15,}|sk-[a-z0-9]{18,})/i.test(r.text))
    }
    const fetch = globalThis.fetch
    globalThis.fetch = async (url, opt) => {
      if (/\/(messages|chat\/completions)(?:\?|$)/.test(String(url))) {
        const body = JSON.parse(opt.body)
        const valid =
          body.model === 'deepseek-flash' &&
          !body.tools?.length &&
          allowed.includes(body.max_tokens) &&
          wire < sent
        if (!valid)
          log('fail', {
            guard: 'wire',
            model: body.model === 'deepseek-flash',
            tools: !!body.tools?.length,
            max: body.max_tokens,
            excess: wire >= sent,
          })
        assert.ok(valid)
        log('wire', { wire: ++wire, max: body.max_tokens })
      }
      return fetch(url, opt)
    }
    let stop = false
    async function worker() {
      while (pos < todo.length && !stop) {
        const r = todo[pos++],
          startedAt = Date.now()
        const hold = cost([Buffer.byteLength(r.text) + 512, r.max])
        if (reserved + hold > cap) {
          stop = true
          return
        }
        reserved += hold
        log('sent', { key: r.key, n: ++sent, max: r.max, tokens: r.tokens })
        let answer = '',
          usage,
          finish = 'unknown'
        try {
          for await (const part of api.stream({
            provider: 'deepseek-account',
            model: 'deepseek-flash',
            reasoningEffort: 'off',
            temperature: 0,
            maxTokens: r.max,
            signal: AbortSignal.timeout(100000),
            messages: [{ role: 'user', content: [{ type: 'text', text: r.text }] }],
          })) {
            if (part.type === 'text-delta') answer += part.text
            if (part.type === 'usage') usage = [part.usage.inputTokens, part.usage.outputTokens]
            if (part.type === 'finish') {
              finish = part.reason?.kind ?? 'unknown'
              if (!usage) {
                const label = String(part.reason?.message ?? part.reason?.error?.message ?? '').match(
                  /unauthorized|timeout|balance|rate limit|expired|login|network|provider|fetch|token|quota|invalid|401|403|429|503/i,
                )
                log('fail', { guard: 'usage', finish, category: label?.[0] ?? 'other' })
              }
            }
          }
          assert.ok(
            usage &&
              usage.every(Number.isSafeInteger) &&
              usage[0] > 0 &&
              usage[1] >= 0 &&
              cost(usage) <= hold,
          )
          reserved += cost(usage) - hold
          log('out', { key: r.key, answer, usage, finish, ms: Date.now() - startedAt })
        } catch (err) {
          stop = true
          log('fail', {
            name: err.name,
            key: r.key,
            code: err.status ?? null,
            line: err.stack?.match(/live.mjs:\d+/)?.[0],
          })
        }
      }
    }
    await Promise.all(Array.from({ length: /^(s|oracle)\./.test(job) ? 4 : 6 }, worker))
    log('run', {
      job,
      sent,
      wire,
      reserved,
      cap,
      upper,
      expected,
      stop,
      provider: 'deepseek-account',
      model: 'deepseek-flash',
    })
    assert.ok(!stop && sent === tasks.length && wire === sent && lines(file + '.out').length === sent)
    process.exit(0)
  }
  setTimeout(
    () =>
      run().catch((err) => {
        log('fail', { name: err.name, line: err.stack?.match(/live.mjs:\d+/)?.[0] })
        process.exit(1)
      }),
    2500,
  )
}
