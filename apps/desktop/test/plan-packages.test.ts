import assert from 'node:assert/strict'
import test from 'node:test'
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { testTempDir } from '../../../test/fixtures/cleanup.ts'
import { quotaPlan } from '@cete/contracts/plans.ts'
import { connectedPlans } from '@cete/contracts/plan-limits.ts'
import { isProvider, resolveProviderEndpoint, validKey } from '@cete/contracts/providers.ts'
import { PlanChannel, verifyIndex } from '../src/plugins/channel.ts'
import { startBackend } from '../src/plugins/backend.ts'
import { PlanServices } from '../src/plugins/services.ts'
import { viewDocument } from '../src/plugins/view.ts'
import { parseStream } from '../src/runtime/providers.ts'

const host = {
  name: 'Test', development: false, open: async () => assert.fail('No external browser'),
  seal: () => assert.fail('No credentials'), decrypt: () => assert.fail('No credentials'),
}
const runner = join(import.meta.dirname, '../dist/plugin.cjs')
const base = 'https://raw.githubusercontent.com/ZzimaR/cete-plugins/main/channel/'
const publisher = readFileSync(join(import.meta.dirname, '../src/plugins/publisher.pem'), 'utf8')
const official = join(import.meta.dirname, '../official/channel')

function sample(onlyView = false, unsafe = false) {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const image = '<svg xmlns="http://www.w3.org/2000/svg"><circle pathLength="100" stroke-dasharray="{{percent}} 100"/></svg>'
  const manifest = {
    apiVersion: 1, id: 'example_plan', name: 'Example', version: '1.2.3', quotaSource: 'example_usage', mode: 'local',
    link: 'https://example.invalid/', url: '', copy: {}, views: ['page'], badge: { image, staticImage: image },
  }
  const code = [
    'exports.manifest = ' + JSON.stringify(manifest),
    "exports.harness = { id: exports.manifest.id, resolve: async () => ({ command: 'example', args: ['client'] }) }",
    "exports.quota = { source: exports.manifest.quotaSource, read: async () => [{ group: 'a', name: 'day', remaining: 37 }] }",
    'exports.activate = () => {',
    '  let connected = false',
    '  return { status: () => ({ connected, models: [] }), refreshModels: async () => false,',
    "    manage: async ({kind}) => { connected = kind === 'connect'; return 'ok' } }",
    '}',
  ].join('\n')
  const payload = gzipSync(JSON.stringify({ code: !onlyView || unsafe ? code : undefined, view: 'document.title = "example"' }))
  const item = onlyView ? { apiVersion: 1, id: 'view_only', mode: 'view', name: 'Solo', version: '1.0.0',
    description: { en: 'Counter', zh: '计数器' }, views: ['dialog'] } : manifest
  const hash = createHash('sha256').update(payload).digest('hex')
  const data = JSON.stringify({ version: 1, releases: [{ manifest: item, hash, bytes: payload.length }] })
  const index = { data, signature: sign(null, Buffer.from(data), privateKey).toString('base64') }
  return { index, hash, payload, key: publicKey.export({ type: 'spki', format: 'pem' }).toString() }
}

test('a third plugin downloads only on install, survives offline and uninstalls completely', async t => {
  const { index, hash, payload, key } = sample()
  const profile = testTempDir(t, 'cete-plans-')
  const channel = new PlanChannel(profile, key)
  const services = new PlanServices(profile, host, channel, runner)
  t.after(() => services.close())
  let downloads = 0, tamper = true
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(init.redirect, 'error')
    if (url === base + 'index.json') return Response.json(index)
    assert.equal(url, base + hash + '.gz')
    downloads++
    return new Response(tamper ? Buffer.alloc(payload.length) : payload)
  })
  await channel.refresh()
  const id = 'example_plan'
  const file = join(profile, 'plan-example_plan.package')
  assert.equal(downloads, 0)
  assert.deepEqual(services.states(), {})
  assert.equal(await services.manage(id, { kind: 'connect' }), 'failed')
  await assert.rejects(services.setInstalled(id, true), /checksum/)
  assert.equal(existsSync(file), false)
  tamper = false
  const installing = services.setInstalled(id, true)
  await assert.rejects(services.setInstalled(id, true))
  await installing
  assert.equal(downloads, 2)
  assert.equal(isProvider(id), true)
  assert.equal(validKey(id, 'unrelated-key'), false)
  assert.equal(resolveProviderEndpoint(id)?.protocol, 'acp')
  assert.equal(await services.manage(id, { kind: 'login' }), 'failed')
  assert.equal(await services.manage(id, { kind: 'connect' }), 'ok')
  const sources = connectedPlans(services.states(), true)
  assert.deepEqual(sources, ['example_usage'])
  assert.match(quotaPlan(sources[0]!)!.badge!.image, /circle/)
  assert.equal((await services.limits(sources[0]))?.[0]?.remaining, 37)
  await assert.rejects(services.setInstalled(id, false), /Disconnect/)
  await services.manage(id, { kind: 'disconnect' })
  const offline = new PlanChannel(profile, key)
  const restored = new PlanServices(profile, host, offline, runner)
  t.after(() => restored.close())
  await restored.restore()
  assert.ok(restored.states()[id])
  assert.equal(downloads, 2)
  const backend = await startBackend(runner, offline.get(id)!)
  t.after(() => backend.stop())
  const launch = await backend.pkg.harness!.resolve()
  assert.equal(launch?.command, 'example')
  launch?.release?.()
  restored.close()
  writeFileSync(file, JSON.stringify({ index, payload: 'ZmFrZQ==' }))
  assert.equal(new PlanChannel(profile, key).get(id), undefined)
  await services.setInstalled(id, false)
  assert.equal(existsSync(file), false)
  assert.equal(services.limits('example_usage'), undefined)
  assert.equal(new PlanChannel(profile, key).get(id), undefined)
})

test('the app trusts only its own publisher, including for local cache entries', async t => {
  const { index, key } = sample()
  assert.throws(() => verifyIndex(index, publisher), /signature/)
  assert.throws(() => verifyIndex({ ...index, data: index.data + ' ' }, key), /signature/)
  assert.equal(readFileSync(join(official, '../publisher.pem'), 'utf8').trim().replaceAll('\r', ''), publisher.trim().replaceAll('\r', ''))
  const profile = testTempDir(t, 'cete-fake-')
  writeFileSync(join(profile, 'plan-fake.package'), '{}')
  const channel = new PlanChannel(profile, publisher)
  t.mock.method(globalThis, 'fetch', async () => Response.json(index))
  await assert.rejects(channel.refresh(), /signature/)
  assert.equal(existsSync(join(profile, 'plan-index.json')), false)
  await assert.rejects(channel.install('../fake', async () => assert.fail()))
})

test('the signed transport streams through its worker without making a paid request', async t => {
  const profile = testTempDir(t, 'cete-transport-')
  const channel = new PlanChannel(profile, publisher)
  t.mock.method(globalThis, 'fetch', async (url: string) => new Response(readFileSync(join(official, url.slice(base.length)))))
  await channel.refresh()
  await channel.install('chatgpt', async () => {})
  const backend = await startBackend(runner, channel.get('chatgpt')!)
  t.after(() => backend.stop())
  const transport = backend.pkg.transport!
  const schema = { name: 'list_folder', description: 'List files', parameters: { type: 'object', properties: {} } }
  // An agent passes full definitions. Only their public schemas belong in the worker.
  const local = { ...schema, execute: async () => assert.fail('Local handler invoked'), output: { render: () => [] } }
  const input = { model: 'test', messages: [], tools: [local] }
  const session = { controller: new AbortController() }
  const body = ['{"type":"response.output_text.delta","delta":"ok"}', '{"type":"response.completed"}']
    .map(line => 'data: ' + line + '\n\n').join('')
  const chunks = await Array.fromAsync(transport.stream(input, 'test', async request => {
    assert.equal(request.model, 'test')
    const namespace = (request.tools as { tools: unknown[] }[])[0]
    assert.deepEqual(namespace?.tools, [{ ...schema, type: 'function', strict: false }])
    return new Response(body)
  }, parseStream, session, {}))
  assert.deepEqual(chunks.map(chunk => chunk.type), ['text-delta', 'finish'])
  await assert.rejects(Array.fromAsync(transport.stream(input, 'test', async () =>
    Response.json({ error: { code: 'context_length_exceeded' } }, { status: 400 }),
  parseStream, session, {})), { cause: 'context-overflow' })
})

test('plugin views are opaque, non-cacheable documents with a nonce and no outbound resources', async () => {
  const page = viewDocument('</script><script>alert(1)</script>')
  const csp = page.headers.get('content-security-policy')!
  assert.match(csp, /sandbox allow-scripts;/)
  assert.match(csp, /script-src 'nonce-/)
  assert.match(csp, /connect-src 'none'/)
  assert.doesNotMatch(csp, /allow-same-origin|allow-popups|unsafe-eval/)
  assert.doesNotMatch(await page.text(), /alert\(1\)/)
  assert.equal(page.headers.get('cache-control'), 'no-store')
})

test('view-only plugins never enter the provider registry or start a backend', async t => {
  for (const unsafe of [false, true]) {
    const { index, payload, key } = sample(true, unsafe)
    const profile = testTempDir(t, 'cete-view-')
    const channel = new PlanChannel(profile, key)
    t.mock.method(globalThis, 'fetch', async (url: string) => url.endsWith('index.json') ? Response.json(index) : new Response(payload))
    await channel.refresh()
    await assert.rejects(channel.install('view_only', async () => assert.fail()))
    if (unsafe) {
      await assert.rejects(channel.install('view_only'), /Unexpected backend/)
      continue
    }
    await channel.install('view_only')
    assert.equal(channel.get('view_only'), undefined)
    assert.equal(channel.views()[0]?.installed, true)
    assert.equal(isProvider('view_only'), false)
    assert.equal(new PlanChannel(profile, key).view('view_only')?.manifest.mode, 'view')
    channel.uninstall('view_only')
    assert.equal(channel.view('view_only'), undefined)
  }
})
