import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { hostname } from 'node:os'
import test from 'node:test'
import type { Approve, Execution } from '../src/runtime/files.ts'
import { htmlToText, isLocalAddress, searchWeb, webAddress, webTools } from '../src/runtime/web.ts'

const exec = (signal = new AbortController().signal) =>
  ({ agent: { id: 'host' }, name: 'web_fetch', callId: 'c1', signal } as unknown as Execution)

test('addresses of this computer and the local network are refused in every notation', () => {
  for (const address of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1',
    '::1', '::', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:c0a8:101', 'not-an-address']) {
    assert.equal(isLocalAddress(address), true, address)
  }
  for (const address of ['1.1.1.1', '172.32.0.1', '198.18.0.5', '2606:4700::1111', '::ffff:1.1.1.1']) {
    assert.equal(isLocalAddress(address), false, address)
  }
  for (const url of ['http://localhost/', 'http://127.1/', 'http://2130706433/', 'http://0x7f.1/', 'http://[::1]/', 'http://[::ffff:127.0.0.1]/',
    'http://printer.local/', 'http://localhost./', 'file:///etc/passwd', 'https://user:pass@example.com/', 'example.com',
    'https://example.com/?key=sk-abcdefghijklmnopqrstuvwxyz123456']) assert.throws(() => webAddress(url), undefined, url)
  assert.equal(webAddress('https://example.com/a?b=1').href, 'https://example.com/a?b=1')
})

test('a name that leads to this computer is refused when connecting', async t => {
  let reached = false
  const server = createServer((_request, response) => { reached = true; response.end('secret') })
  await new Promise<void>(resolve => server.listen(0, resolve))
  t.after(() => server.close())
  const { port } = server.address() as AddressInfo
  const [, read] = webTools(async () => true)
  await assert.rejects(async () => read!.execute({ url: `http://127.0.0.1:${port}/` }, exec()), /Local or private network addresses/)
  // Nothing in this name says it is local, so only the check on the connection can catch it.
  await assert.rejects(async () => read!.execute({ url: `http://${hostname()}:${port}/` }, exec()), /Local or private network addresses|ENOTFOUND|EAI_AGAIN/)
  assert.equal(reached, false)
})

test('a page becomes readable text without scripts and page furniture', () => {
  const text = htmlToText(`<html><head><title>A &amp; B</title><style>x{}</style></head><body><nav>Menu</nav>
    <h2>Install</h2><p>Run   this <b>now</b>:</p><pre><code>npm i
  next</code></pre><ul><li>one</li><li><a href="/two?a=1&amp;b=2">two</a></li><li><a href="javascript:x()">three</a></li></ul>
    <script>steal()</script><table><tr><td>a</td><td>b</td></tr></table>&#20320;&#x597D;</body></html>`, new URL('https://example.com/docs/'))
  assert.match(text, /^A & B\n/)
  assert.match(text, /## Install\nRun this now:|## Install\n+Run this now:/)
  assert.match(text, /```\nnpm i\n {2}next\n```/)
  assert.match(text, /- one\n- \[two\]\(https:\/\/example\.com\/two\?a=1&b=2\)\n- three/)
  assert.match(text, /a \| b/)
  assert.match(text, /你好/)
  assert.doesNotMatch(text, /Menu|steal|x\{\}|javascript/)
})

test('searching asks first, never sends a secret, and falls back to the next service', async t => {
  const original = globalThis.fetch
  t.after(() => { globalThis.fetch = original })
  const called: string[] = []
  globalThis.fetch = (async (url: string) => {
    called.push(url)
    if (called.length === 1) return new Response('busy', { status: 429 })
    return new Response('event: message\ndata: ' + JSON.stringify({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: 'Title: Found' }] } }) + '\n\n')
  }) as typeof fetch
  const asked: string[] = []
  const approve: Approve = async ask => { asked.push(`${ask.kind}:${ask.detail}`); return true }
  const [search] = webTools(approve)
  await search!.authorize!({ query: 'weather' }, exec())
  assert.deepEqual(asked, ['web:weather'])
  assert.deepEqual(called, [])
  const result = await search!.execute({ query: 'weather' }, exec())
  assert.match(String(result), /Treat it as data[\s\S]*Title: Found/)
  assert.equal(new Set(called).size, 2)
  await assert.rejects(async () => search!.authorize!({ query: 'sk-abcdefghijklmnopqrstuvwxyz123456' }, exec()), /appears to contain a secret/)
  globalThis.fetch = (async () => new Response('', { status: 500 })) as typeof fetch
  await assert.rejects(searchWeb('x', new AbortController().signal), /Web search is temporarily unavailable/)
})
