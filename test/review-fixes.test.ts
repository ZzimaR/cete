import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { CeteStore, createCeteFetchRoutes, CeteRuntime } from '../packages/core/src/host.ts'
import { CeteMemoryService } from '../packages/core/src/memory/service.ts'
import { parseSkillMarkdown } from '../packages/core/src/skills/importer.ts'
import { nextCronMs } from '../packages/core/src/schedules.ts'
import { estimateTokens } from '../packages/core/src/context/budget.ts'
import { truncateToTokenBudget } from '../packages/core/src/context/budget.ts'
import { createMentionIndex, isDirectAssignment } from '../packages/contracts/src/mentions.ts'
import { parseSpeakers } from '../packages/core/src/collaboration/router.ts'
import { coordinateFileWrites } from '../packages/core/src/execution/file-writes.ts'
import type { AgentContext } from '../packages/core/src/services.ts'
import { ceteApi } from '../packages/workbench/src/api/index.ts'
import { afterTest, testTempDir } from './fixtures/cleanup.ts'

test('M5: getAttachment rejects sibling-prefix traversal and current-directory entries', (t) => {
  const dir = testTempDir(t, 'cete-att-sec-')
  const store = new CeteStore(dir)
  const siblingDir = join(dir, 'attachments-evil')
  mkdirSync(siblingDir, { recursive: true })
  writeFileSync(join(siblingDir, 'secret.txt'), 'TOP_SECRET', 'utf8')

  const indexPath = join(dir, 'attachments', 'index.json')
  writeFileSync(indexPath, JSON.stringify({
    'att-sibling': {
      id: 'att-sibling',
      fileName: 'secret.txt',
      storedName: '../attachments-evil/secret.txt',
      mimeType: 'text/plain',
      size: 10,
      createdAtMs: Date.now(),
    },
    'att-dot': {
      id: 'att-dot',
      fileName: 'dot',
      storedName: '.',
      mimeType: 'text/plain',
      size: 0,
      createdAtMs: Date.now(),
    },
  }), 'utf8')

  assert.equal(store.getAttachment('att-sibling'), undefined)
  assert.equal(store.getAttachment('att-dot'), undefined)
  assert.throws(() => store.readAttachmentBytes('att-sibling'), /not found/i)
})

test('M6 & M8: CeteMemoryService handles NUL bytes, escapes LIKE wildcards, and updates atomically', (t) => {
  const dir = testTempDir(t, 'cete-mem-sec-')
  const svc = new CeteMemoryService(dir)
  afterTest(t, () => svc.dispose())

  const m1 = svc.create({ scope: 'user', type: 'fact', content: 'Build is 100% deterministic' })
  const m2 = svc.create({ scope: 'user', type: 'fact', content: 'Build is 1000 times faster' })
  svc.create({ scope: 'user', type: 'fact', content: 'Uses snake_case_flag in config' })
  svc.create({ scope: 'user', type: 'fact', content: 'Uses snakeXcaseXflag in config' })

  assert.doesNotThrow(() => svc.list({ query: 'abc\0def' }))

  // Literal '%' must not act as wildcard matching '1000'
  const pctMatches = svc.list({ query: '100%' })
  assert.deepEqual(pctMatches.map(m => m.id), [m1.id])

  // Literal '_' must not act as single-char wildcard matching 'X'
  const underMatches = svc.list({ query: 'snake_case' })
  assert.equal(underMatches.length, 1)
  assert.match(underMatches[0]!.content, /snake_case_flag/)

  // Updating a deleted record must throw CETE_NOT_FOUND and not create a ghost FTS row
  svc.remove(m2.id)
  assert.throws(() => svc.update(m2.id, { content: 'ghost-marker-xyz' }), /not found/i)
  assert.deepEqual(svc.list({ query: 'ghost-marker-xyz' }), [])
})

test('M10: parseSkillMarkdown preserves ## subheadings, fenced code blocks, and unindented YAML lists', () => {
  const md = [
    '---',
    'name: 架构评审',
    'description: 系统架构评审清单',
    'triggers:',
    '- 架构',
    '- review',
    'tags:',
    '- architecture',
    '---',
    '',
    '## 执行步骤',
    '1. 阅读设计文档',
    '',
    '## 子章节说明',
    '保留这个二级标题和正文',
    '',
    '```markdown',
    '## 验证要求',
    '- 这在代码块里，不应切分章节',
    '```',
    '',
    '## 验证要求',
    '- 检查单点故障',
    '- 检查降级预案',
  ].join('\n')

  const parsed = parseSkillMarkdown(md)
  assert.equal(parsed.name, '架构评审')
  assert.deepEqual(parsed.triggers, ['架构', 'review'])
  assert.deepEqual(parsed.tags, ['architecture'])
  assert.match(parsed.instructions, /## 子章节说明/)
  assert.match(parsed.instructions, /保留这个二级标题和正文/)
  assert.match(parsed.instructions, /这在代码块里，不应切分章节/)
  assert.deepEqual(parsed.validation, ['检查单点故障', '检查降级预案'])
})

test('M4: coordinateFileWrites enforces assertWriteAllowed on bash and pwsh tools', async (t) => {
  const dir = testTempDir(t, 'cete-shell-fence-')
  const handlers: Array<(exec: { name: string; arguments: Record<string, unknown>; signal: AbortSignal }, next: () => Promise<string>) => Promise<string>> = []
  const fakeCtx = {
    on(event: string, fn: (exec: { name: string; arguments: Record<string, unknown>; signal: AbortSignal }, next: () => Promise<string>) => Promise<string>) {
      if (event === 'tools/execute') handlers.push(fn)
    },
    get() { return undefined },
  } as unknown as AgentContext

  let leaseLost = false
  coordinateFileWrites(fakeCtx, dir, dir, () => {
    if (leaseLost) throw new Error('LEASE_LOST')
  })

  assert.equal(handlers.length, 1)
  const mw = handlers[0]!
  const signal = new AbortController().signal

  // Allowed while lease is held
  assert.equal(await mw({ name: 'bash', arguments: { command: 'echo hi' }, signal }, async () => 'ran'), 'ran')
  assert.equal(await mw({ name: 'pwsh', arguments: { command: 'echo hi' }, signal }, async () => 'ran'), 'ran')

  // Blocked after lease loss
  leaseLost = true
  await assert.rejects(() => mw({ name: 'bash', arguments: { command: 'rm -rf x' }, signal }, async () => 'ran'), /LEASE_LOST/)
  await assert.rejects(() => mw({ name: 'pwsh', arguments: { command: 'Remove-Item x' }, signal }, async () => 'ran'), /LEASE_LOST/)
  // Read-only tool without write paths is still allowed
  assert.equal(await mw({ name: 'read', arguments: { file_path: 'a.ts' }, signal }, async () => 'read-ok'), 'read-ok')
})

test('M11: /api/cete/messages-clear checks outbox.assertIdle using canonical bot ID when called with display name', async (t) => {
  const dir = testTempDir(t, 'cete-clear-outbox-')
  const store = new CeteStore(dir)
  const runtime = new CeteRuntime({ get() {} } as never, store, { dataDir: dir })
  const hold = Promise.withResolvers<never>()
  runtime.ask = () => hold.promise
  afterTest(t, () => {
    hold.reject(new Error('test cleanup'))
    hold.promise.catch(() => {})
    runtime.dispose()
  })
  const bot = store.saveBot({ name: 'AliceDisplay', mode: 'chat' })
  store.appendMessage(bot.id, { role: 'user', text: 'hello' })

  // Submit an outbox entry under canonical bot.id (stays active while runtime.ask is held)
  runtime.outbox.submit(bot.id, {
    id: 'msg-pending-0001',
    text: 'queued item',
    attachmentIds: [],
    fileNames: [],
  })

  const routes = createCeteFetchRoutes(runtime)
  const clearRoute = routes.find(r => r.path === '/api/cete/messages-clear')!
  assert.ok(clearRoute)

  // Calling with display name must resolve to bot.id and hit outbox.assertIdle (409)
  const res = await clearRoute.fetch(new Request('http://localhost/api/cete/messages-clear', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ botId: 'AliceDisplay' }),
  }))
  assert.equal(res.status, 409)
  assert.equal(store.getMessageCount(bot.id), 1)
})

test('M15 & M16: ceteApi.sendStream surfaces non-JSON HTTP errors and parses CRLF + EOF SSE frames', async (t) => {
  const origFetch = globalThis.fetch
  afterTest(t, () => { globalThis.fetch = origFetch })

  // M15: Non-JSON 502 body must throw the text error, not JSON.parse SyntaxError
  globalThis.fetch = (async () => new Response('502 Bad Gateway', { status: 502 })) as typeof fetch
  await assert.rejects(
    () => ceteApi.sendStream({ botId: 'bot-1', text: 'hi' }, () => {}),
    (err: unknown) => err instanceof Error && !(err instanceof SyntaxError) && err.message === '502 Bad Gateway',
  )

  // M16: CRLF framing + trailing event without final blank line
  const enc = new TextEncoder()
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(enc.encode('data: {"type":"run-start","runId":"r1","targetId":"b1"}\r\n\r\n'))
      controller.enqueue(enc.encode('data: {"type":"run-done","runId":"r1","targetId":"b1"}'))
      controller.close()
    },
  })
  globalThis.fetch = (async () => new Response(stream, {
    status: 200,
    headers: { 'content-type': 'text/event-stream' },
  })) as typeof fetch

  const events: Array<{ type: string }> = []
  await ceteApi.sendStream({ botId: 'bot-1', text: 'hi' }, (ev) => events.push({ type: ev.type }))
  assert.deepEqual(events.map(e => e.type), ['run-start', 'run-done'])
})

test('Direct assignment agrees with the leading mention even when the member is mentioned later', () => {
  const members = [{ name: 'Dev' }]
  const index = createMentionIndex(members)
  const chars = [...Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)), ...'，。！？、：；Kſ']
  for (const ch of chars) {
    for (const suffix of [ch, '.' + ch]) {
      const text = '@Dev' + suffix + ' ask @Dev'
      const leading = index.matchNames(text)[0]?.index === 0
      assert.equal(isDirectAssignment(text, members), leading, text)
    }
  }
})

test('L1, L2, L4, L5: budget cap, strict cron parsing, mention boundary, and safe parseSpeakers', () => {
  // L1: truncateToTokenBudget never exceeds maxTokens on ASCII or tiny budgets
  const ascii = 'a'.repeat(500)
  const truncated = truncateToTokenBudget(ascii, 50)
  assert.ok(estimateTokens(truncated) <= 50, `expected <= 50, got ${estimateTokens(truncated)}`)
  assert.equal(truncateToTokenBudget(ascii, 5), '')

  // L2: malformed cron fields are rejected
  assert.throws(() => nextCronMs('/5 * * * *', Date.now()), /Invalid cron/i)
  assert.throws(() => nextCronMs('-5 * * * *', Date.now()), /Invalid cron/i)
  assert.throws(() => nextCronMs('1-2-3 * * * *', Date.now()), /Invalid cron/i)
  assert.doesNotThrow(() => nextCronMs('*/5 9-17 * * 1-5', Date.now()))

  // L4: isDirectAssignment requires boundary after @name
  assert.equal(isDirectAssignment('@DevOps please ask @Dev to check', [{ name: 'Dev' }]), false)
  assert.equal(isDirectAssignment('@Dev please check', [{ name: 'Dev' }]), true)

  // L5: parseSpeakers returns undefined instead of throwing on malformed JSON
  assert.equal(parseSpeakers('{"speakers": [invalid json} and {extra}', []), undefined)
})
