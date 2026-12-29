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
import { serviceTool, toolId } from '../src/extensions/services.ts'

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
  const [item] = JSON.parse(readFileSync(resolve('market/index.json'), 'utf8'))
  const data = readFileSync(resolve('market/review_notes/manifest.json'))
  const plugin = verifyPackage(item, data)
  assert.throws(() => verifyPackage(item, Buffer.concat([data, Buffer.from(' ')])))
  assert.throws(() => verifyPackage({ ...item, version: '1.0.1' }, data))
  assert.ok(!('roles' in bundle({ ...plugin, roles: ['owner'] } as typeof plugin)))
  assert.notEqual(toolId('a', 'tool.a'), toolId('a', 'tool-a'))
  assert.notEqual(toolId('a', 'tool'), toolId('b', 'tool'))
  for (const url of ['https://x.test/mcp?k=1', 'http://x.test', 'https://user:pass@x.test']) assert.throws(() => endpointUrl(url))
  assert.throws(() => serviceTool({ name: 'tool', inputSchema: { type: 'object', pattern: 'bad' } }))
  assert.throws(() => serviceTool({ name: 'tool', description: 'do-not-leak', inputSchema: { type: 'object' } }, 'do-not-leak'))
})
