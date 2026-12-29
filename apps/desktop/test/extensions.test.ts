import assert from 'node:assert/strict'
import { join, resolve } from 'node:path'
import { writeFileSync } from 'node:fs'
import test from 'node:test'
import { testTempDir } from '../../../test/fixtures/cleanup.ts'
import { extensionCatalog } from '../src/extensions/catalog.ts'
import { browserClient, pageUrl } from '../src/extensions/browser.ts'
import { callMcp } from '../src/extensions/mcp.ts'
import { executeTool } from '@cete/core/runtime/tool-execution.ts'
import type { Tool } from '../src/runtime/files.ts'

const plugin = {
  id: 'count', roles: ['tester'], type: 'mcp', command: process.execPath,
  args: [resolve(import.meta.dirname, '../examples/word-count.mjs')], tool: 'count_words', description: 'Count words',
  parameters: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false },
}
const browser = { id: 'reader', type: 'browser', roles: ['tester'], origins: ['https://example.org'] }
const invalid = () => assert.fail('Unexpected config error')
const invoke = (tool: Tool, args: object, signal = new AbortController().signal) =>
  executeTool(tool, { name: tool.name, type: 'tool-call', id: 'call', arguments: JSON.stringify(args) }, 'test', signal, [], () => {})

test('external tools are opt-in, restricted to stable IDs and invalid configuration fails closed', t => {
  const profile = testTempDir(t, 'cete-extensions-')
  let warnings = 0
  const catalog = extensionCatalog(profile, async () => false, async () => '', () => { warnings++ })
  assert.deepEqual(catalog.extensions(), [])
  const save = (entries: unknown[]) => writeFileSync(join(profile, 'extensions.json'), JSON.stringify(entries))
  save([plugin])
  assert.equal(catalog.extensions().length, 1)
  assert.equal(catalog.allowExtension('tester', 'ext_count'), true)
  assert.equal(catalog.allowExtension('other', 'ext_count'), false)
  for (const bad of [[plugin, plugin], [{ ...plugin, command: 'node' }], [{ ...browser, origins: ['http://example.com'] }],
    [{ ...plugin, parameters: { type: 'object' } }], [{ ...browser, roles: [] }]]) {
    save(bad)
    assert.deepEqual(catalog.extensions(), [])
    assert.equal(catalog.allowExtension('tester', 'ext_count'), false)
  }
  assert.equal(warnings, 1)
})

test('an approved MCP tool starts a real plugin and returns its result, invalid arguments never reach approval', async t => {
  const profile = testTempDir(t, 'cete-extensions-')
  writeFileSync(join(profile, 'extensions.json'), JSON.stringify([plugin]))
  let approvals = 0
  const catalog = extensionCatalog(profile, async ask => {
    assert.equal(ask.kind, 'tool')
    assert.equal(ask.canRemember, undefined)
    assert.ok(ask.detail.includes('count_words'))
    approvals++
    return true
  }, async () => '', invalid)
  t.after(() => catalog.dispose())
  const [tool] = catalog.extensions()
  await assert.rejects(invoke(tool!, { text: 4 }))
  await assert.rejects(invoke(tool!, { text: 'sk-' + 'x'.repeat(24) }))
  assert.equal(approvals, 0)
  assert.match(await invoke(tool!, { text: 'one two three' }), /Words: 3/)
  assert.equal(approvals, 1)
})

test('MCP handles missing tools, cancellation and an unresponsive process', async () => {
  await assert.rejects(callMcp({ ...plugin, tool: 'missing' }, {}, AbortSignal.timeout(5000)), /MCP/)
  await assert.rejects(callMcp({ ...plugin, args: ['-e', 'setInterval(()=>{},1000)'] }, {}, AbortSignal.timeout(200)), { name: 'TimeoutError' })
})

test('browser approval is bound to one exact call and invalidated by configuration edits', async t => {
  const profile = testTempDir(t, 'cete-extensions-')
  const path = join(profile, 'extensions.json')
  writeFileSync(path, JSON.stringify([browser]))
  const args = { url: 'https://example.org/docs' }
  let approvals = 0, reads = 0
  const [tool] = extensionCatalog(profile, async () => {
    if (++approvals === 1) return false
    if (approvals === 3) writeFileSync(path, '[]')
    return true
  }, async url => { assert.equal(url, args.url); reads++; return 'safe' }, invalid).extensions()
  for (const url of ['https://other.org/', 'https://name@example.org/', 'file:///tmp/test', 'http://example.org/']) {
    await assert.rejects(invoke(tool!, { url }))
  }
  assert.equal(approvals, 0)
  await assert.rejects(invoke(tool!, args), /denied/)
  assert.match(await invoke(tool!, args), /safe/)
  await assert.rejects(invoke(tool!, args), /changed/)
  assert.equal(reads, 1)
})

test('extension shutdown aborts pending external work and removes every grant', async t => {
  const profile = testTempDir(t, 'cete-extensions-')
  writeFileSync(join(profile, 'extensions.json'), JSON.stringify([browser]))
  const started = Promise.withResolvers<void>()
  const catalog = extensionCatalog(profile, async () => true, (_url, signal) => new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true })
    started.resolve()
  }), invalid)
  const [tool] = catalog.extensions()
  const result = assert.rejects(invoke(tool!, { url: 'https://example.org/docs' }), { name: 'AbortError' })
  await started.promise
  await catalog.dispose()
  await result
  assert.deepEqual(catalog.extensions(), [])
  assert.equal(catalog.allowExtension('tester', 'ext_reader'), false)
})

test('browser IPC cancellation forgets late replies and cannot settle a different read', async () => {
  const sent: { id: number; kind: string }[] = []
  const client = browserClient(message => sent.push(message))
  const controller = new AbortController()
  const url = pageUrl('http://127.0.0.1:1234/').href
  const first = client.read(url, controller.signal)
  const second = client.read(url, AbortSignal.timeout(5000))
  controller.abort()
  await assert.rejects(first, { name: 'AbortError' })
  assert.equal(sent[2]?.kind, 'browse-cancel')
  client.deliver(sent[0]!.id, 'stale')
  client.deliver(sent[1]!.id, 'current')
  assert.equal(await second, 'current')
})
