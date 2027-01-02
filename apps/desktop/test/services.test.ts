import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { testTempDir } from '../../../test/fixtures/cleanup.ts'
import { McpPool, endpointUrl } from '../src/extensions/mcp.ts'
import { ExtensionRegistry } from '../src/extensions/registry.ts'
import { extensionCatalog } from '../src/extensions/catalog.ts'
import { bundle, verifyPackage } from '../src/extensions/packages.ts'
import { locateProgram, serviceTool, toolId } from '../src/extensions/services.ts'
import { compileToolSchema } from '@cete/core/tools/schema.ts'

test('MCP sessions reuse one local process, reconnect after idle or exit, and do not inherit keys', async t => {
  const script = [
    "const lines=require('node:readline').createInterface({input:process.stdin})",
    "lines.on('line',line=>{const {method,id,params}=JSON.parse(line);",
    "const result=method==='server/discover'?{capabilities:{tools:{}}}:method==='tools/list'?",
    "{tools:[{name:'pid',inputSchema:{type:'object'}}]}:{content:[{type:'text',text:String(process.pid)}]};",
    "if(process.env.CETE_SECRET_CANARY||params?.arguments?.exit)process.exit(1);",
    "console.log(JSON.stringify({jsonrpc:'2.0',id,result}))})",
  ].join('\n')
  const pool = new McpPool(120)
  process.env.CETE_SECRET_CANARY = 'unavailable'
  t.after(() => { pool.clear(); delete process.env.CETE_SECRET_CANARY })
  const call = (exit = false) => pool.use('local', { command: process.execPath, args: ['-e', script] },
    AbortSignal.timeout(5000), (_, client) => client.call('pid', { exit }))
  const first = await call()
  assert.equal(await call(), first)
  await delay(300)
  const next = await call()
  assert.notEqual(first, next)
  await assert.rejects(call(true))
  assert.notEqual(await call(), next)
})

test('Streamable HTTP binds keys, rejects redirects, and invalidates approvals on disable', async t => {
  const dir = testTempDir(t, 'cete-http-')
  let leaked = false, calls = 0
  const authorized: string[] = []
  const server = createServer(async (req, res) => {
    if (req.url === '/other') { leaked = true; res.writeHead(403).end(); return }
    if (req.url === '/redirect') { res.writeHead(307, { Location: '/other' }).end(); return }
    if (req.method === 'DELETE') return res.writeHead(200).end()
    let data = ''
    for await (const chunk of req) data += chunk
    const { id, method } = JSON.parse(data)
    if (req.headers.authorization === 'Bearer sample-key-123') authorized.push(method)
    if (method === 'server/discover') return res.writeHead(400).end('Not initialized')
    if (method !== 'initialize' && req.headers['mcp-session-id'] !== 'demo') return res.writeHead(400).end()
    if (method === 'notifications/initialized') return res.writeHead(202).end()
    if (method === 'initialize') res.setHeader('Mcp-Session-Id', 'demo')
    const result = method === 'initialize' ? { protocolVersion: '2025-11-25', capabilities: { tools: {} } }
      : method === 'tools/list' ? { tools: ['one', 'two'].map(name => ({ name, inputSchema: { type: 'object' } })) }
        : { content: [{ type: 'text', text: String(++calls) + ' sample-key-123' }] }
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id, result }))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => { server.close(); server.closeAllConnections() })
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const root = 'http://127.0.0.1:' + address.port
  const draft = { id: 'sample', url: root + '/mcp' }
  const grants = { roles: ['tester'], selected: ['one'] }
  const approved = Promise.withResolvers<void>()
  let allow = true
  const catalog = extensionCatalog(dir, async () => { if (!allow) await approved.promise; return true }, async () => '', () => assert.fail())
  t.after(() => catalog.dispose())
  const host = { choose: async () => undefined, share: async () => {}, update: catalog.update,
    seal: (text: string) => Buffer.from(text).toString('base64'), open: (text: string) => Buffer.from(text, 'base64').toString() }
  const registry = new ExtensionRegistry(dir, host)
  assert.ok((await registry.manage({ action: 'test', draft: { ...draft, url: root + '/redirect' }, key: 'sample-key-123' })).error)
  assert.equal(leaked, false)
  const result = await registry.manage({ action: 'test', draft, key: 'sample-key-123' })
  assert.equal(result.tested?.tools.length, 2)
  assert.equal(calls, 0)
  const saved = await registry.manage({ action: 'save', ticket: result.ticket!, ...grants })
  assert.ok(!JSON.stringify(saved).includes('sample-key-123'))
  const file = join(dir, 'plugins/catalog.json')
  const content = readFileSync(file, 'utf8')
  assert.ok(!content.includes('sample-key-123'))
  assert.equal(new ExtensionRegistry(dir, host).active().length, 1)
  writeFileSync(file, content.replace(draft.url, root + '/other'))
  assert.equal(new ExtensionRegistry(dir, host).active().length, 0)
  assert.deepEqual(authorized, ['server/discover', 'initialize', 'notifications/initialized', 'tools/list'])
  assert.equal(catalog.extensions().length, 1)
  const [tool] = catalog.extensions()
  assert.equal(catalog.allowExtension('other', tool!.name), false)
  const invoke = () => tool!.execute({}, { name: tool!.name, callId: 'demo', arguments: {}, signal: AbortSignal.timeout(5000),
    agent: { id: 'tester' } })
  assert.doesNotMatch(String(await invoke()), /sample-key-123/)
  assert.equal(calls, 1)
  allow = false
  const blocked = invoke()
  await registry.manage({ action: 'set', id: draft.id, enabled: false, ...grants })
  approved.resolve()
  await assert.rejects(blocked)
  assert.equal(catalog.extensions().length, 0)
  assert.equal(calls, 1)
})

test('Plugin downloads are pinned and passive. Tool names cannot collide after normalization', () => {
  const rows = JSON.parse(readFileSync(resolve('apps/desktop/official/market/index.json'), 'utf8')) as Array<{ id: string; name: string; version: string; sha256: string; url: string }>
  const item = rows.find(entry => entry.id === 'review_notes')!
  const data = readFileSync(resolve('apps/desktop/official/market/review_notes/manifest.json'))
  const plugin = verifyPackage(item, data)
  assert.throws(() => verifyPackage(item, Buffer.concat([data, Buffer.from(' ')])))
  assert.throws(() => verifyPackage({ ...item, version: '9.9.9' }, data))
  assert.ok(plugin.description)
  for (const description of ['x'.repeat(201), 'hidden\u202etext', 5, null]) {
    assert.throws(() => bundle({ ...plugin, description } as typeof plugin))
  }
  const locales = { zh: { name: '审查笔记', description: '按严重程度汇总审查发现。' } }
  assert.deepEqual(bundle({ ...plugin, locales }).locales, locales)
  assert.equal(bundle({ ...plugin, locales }).name, plugin.name)
  assert.throws(() => bundle({ ...plugin, locales: { zh: { name: 'x'.repeat(81) } } }))
  assert.throws(() => bundle({ ...plugin, locales: { en: { description: 'hidden\u202etext' } } }))
  assert.ok(!('description' in bundle({ ...plugin, description: undefined })))
  assert.ok(!('roles' in bundle({ ...plugin, roles: ['owner'] } as typeof plugin)))
  assert.notEqual(toolId('a', 'tool.a'), toolId('a', 'tool-a'))
  assert.notEqual(toolId('a', 'tool'), toolId('b', 'tool'))
  for (const url of ['https://x.test/mcp?k=1', 'http://x.test', 'https://user:pass@x.test']) assert.throws(() => endpointUrl(url))
  assert.throws(() => serviceTool({ name: 'tool', description: 'do-not-leak', inputSchema: { type: 'object' } }, ['do-not-leak']))
})

test('Standard schemas from outside are accepted, and nothing in them runs here', () => {
  const inputSchema = {
    $schema: 'https://json-schema.org/draft/2020-12/schema', type: 'object', additionalProperties: true,
    $defs: { node: { type: 'object', properties: { child: { $ref: '#/$defs/node' }, name: { type: 'string' } } } },
    properties: {
      pattern: { type: 'string', description: 'File name' },
      url: { type: 'string', format: 'uri', minLength: 1 },
      code: { type: 'string', pattern: '^(a+)+$' },
      count: { type: ['integer', 'null'], exclusiveMinimum: 0, default: 5 },
      tree: { $ref: '#/$defs/node' },
      odd: { description: 'Unusual', minLength: 2, properties: { x: {} } },
      far: { $ref: 'https://example.org/schema.json' },
    },
    required: ['pattern', 'missing'],
  }
  const { parameters } = serviceTool({ name: 'search', inputSchema })
  const { properties, required } = parameters as { properties: Record<string, Record<string, unknown>>; required: string[] }
  assert.deepEqual(required, ['pattern'])
  assert.equal(properties.url!.description, 'format: uri')
  assert.deepEqual(properties.code, { type: 'string', description: 'pattern: ^(a+)+$' })
  assert.deepEqual([properties.odd, properties.far], [{ description: 'Unusual' }, {}])
  const validate = compileToolSchema(parameters)
  assert.equal(validate({ pattern: '*.md', count: null, tree: { child: { name: 'a' } }, code: 'a'.repeat(40) + '!' }), true)
  assert.equal(validate({ pattern: '*.md', count: 0 }), false)
  assert.equal(validate({ count: 1 }), false)
  assert.equal(validate({ pattern: '', other: 1 }), false)
  // A saved tool goes through the same steps again when the app starts.
  assert.deepEqual(serviceTool({ name: 'search', inputSchema: parameters }).parameters, parameters)
  assert.throws(() => serviceTool({ name: 'tool', inputSchema: { type: 'object', properties: JSON.parse('{"__proto__":{}}') } }))
  assert.throws(() => serviceTool({ name: 'tool', inputSchema: { type: 'string' } }))
})

test('Local programs start by name with their own encrypted variables, and changing the program asks for them again', async t => {
  const dir = testTempDir(t, 'cete-local-')
  const script = join(dir, 'service.mjs')
  writeFileSync(script, `import { createInterface } from 'node:readline'
if (!process.env.DEMO_KEY) { console.error('Set DEMO_KEY first'); process.exit(1) }
for await (const line of createInterface({ input: process.stdin })) {
  const { id, method } = JSON.parse(line)
  // Services written with the Python SDK answer an unknown request this way.
  const reply = method === 'server/discover' ? { error: { code: -32602, message: 'Invalid request parameters' } }
    : { result: method === 'initialize' ? { protocolVersion: '2025-11-25', capabilities: { tools: {} } }
      : method === 'tools/list' ? { tools: [{ name: 'show', inputSchema: { type: 'object' } }] }
      : { content: [{ type: 'text', text: [process.env.DEMO_KEY, process.env.CETE_SECRET_CANARY, !!process.env.PATH].join(' ') }] } }
  if (id !== undefined) console.log(JSON.stringify({ jsonrpc: '2.0', id, ...reply }))
}`)
  process.env.CETE_SECRET_CANARY = 'unavailable'
  t.after(() => { delete process.env.CETE_SECRET_CANARY })
  const catalog = extensionCatalog(dir, async () => true, async () => '', () => assert.fail())
  t.after(() => catalog.dispose())
  const host = { choose: async () => undefined, share: async () => {}, update: catalog.update,
    seal: (text: string) => Buffer.from(text).toString('base64'), open: (text: string) => Buffer.from(text, 'base64').toString() }
  const registry = new ExtensionRegistry(dir, host)
  const draft = { id: 'demo', command: process.execPath, args: [script], env: ['DEMO_KEY'] }
  const values = { DEMO_KEY: 'sample-value-123' }

  assert.match((await registry.manage({ action: 'test', draft: { ...draft, command: 'cete-no-such-program' }, values })).error!, /Program not found/)
  assert.match((await registry.manage({ action: 'test', draft })).error!, /a value for every environment variable/)
  assert.match((await registry.manage({ action: 'test', draft: { ...draft, env: [] } })).detail!, /Set DEMO_KEY first/)
  const tested = await registry.manage({ action: 'test', draft, values })
  assert.equal(tested.error, undefined)
  await registry.manage({ action: 'save', ticket: tested.ticket!, roles: ['tester'], selected: ['show'] })
  assert.ok(!readFileSync(join(dir, 'plugins/catalog.json'), 'utf8').includes('sample-value-123'))

  const [tool] = catalog.extensions()
  const text = String(await tool!.execute({}, { name: tool!.name, callId: 'demo', arguments: {}, signal: AbortSignal.timeout(5000), agent: { id: 'tester' } }))
  assert.match(text, /\[redacted\]  true/)
  assert.doesNotMatch(text, /unavailable|sample-value/)

  assert.equal((await registry.manage({ action: 'test', draft })).error, undefined)
  assert.match((await registry.manage({ action: 'test', draft: { ...draft, args: [script, '--other'] } })).error!, /a value for every environment variable/)
  assert.equal(new ExtensionRegistry(dir, host).active()[0]?.secret.values?.DEMO_KEY, 'sample-value-123')

  const npx = locateProgram({ id: 'demo', command: 'npx', args: ['-y', 'demo'] })
  assert.ok('command' in npx && npx.args.slice(-2).join() === '-y,demo' && !/\.cmd$/i.test(npx.command))
  await assert.rejects(new McpPool().use('demo', { command: 'node', args: [script] }, AbortSignal.timeout(5000), () => {}))
})
