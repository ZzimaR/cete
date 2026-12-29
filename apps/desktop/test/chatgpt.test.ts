import assert from 'node:assert/strict'
import test from 'node:test'
import { generateKeyPairSync, sign } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { ChatGPTAccounts } from '../src/main/chatgpt.ts'
import { ModelClient } from '../src/runtime/providers.ts'

test('loopback login binds registration, identity and grants, rotates once, and retains only the account after logout', { timeout: 15000 }, async t => {
  const dir = mkdtempSync(join(tmpdir(), 'cete-account-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const iss = 'https://auth.openai.com'
  const client = 'oaiapp_fixture'
  let nonce = '', hostId = '', sub = 'one', rotations = 0, revoke = false, consent = true
  let pending: ReturnType<typeof Promise.withResolvers<void>> | undefined
  const real = fetch
  const encode = (obj: unknown) => Buffer.from(JSON.stringify(obj)).toString('base64url')
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(init.redirect, 'error')
    if (url === iss + '/.well-known/openid-configuration') return Response.json({ issuer: iss, jwks_uri: iss + '/keys', revocation_endpoint: iss + '/end' })
    if (url === iss + '/keys') return Response.json({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'one' }] })
    if (url === 'https://api.openai.com/v1/models') return Response.json({ models: [
      { slug: 'alpha', display_name: 'Alpha', visibility: 'list' }, { slug: 'beta', visibility: 'hide' },
    ] })
    const form = init.body as URLSearchParams
    assert.equal(form.get('client_id'), client)
    if (url === iss + '/end') {
      revoke = form.get('token') === 'second'
      return new Response('', { status: 400 })
    }
    assert.equal(url, iss + '/api/accounts/oauth/token')
    if (form.get('grant_type') === 'refresh_token') {
      rotations++
      return Response.json({ access_token: 'fresh', refresh_token: 'second', expires_in: 3600 })
    }
    assert.ok(form.has('code_verifier'))
    const claims = { iss, sub, aud: client, nonce, exp: Date.now()/1000+300 }
    const body = encode({ alg: 'RS256', kid: 'one' }) + '.' + encode(claims)
    const signature = sign('RSA-SHA256', Buffer.from(body), privateKey).toString('base64url')
    return Response.json({ id_token: body + '.' + signature, access_token: 'fixture', refresh_token: consent ? 'first' : undefined, expires_in: 3600,
      scope: consent ? 'openid chatgpt.tokens.use.direct' : 'openid' })
  })
  const file = join(dir, 'fixture')
  const host = {
    seal: (s: string) => s, decrypt: (s: string) => s,
    async open(url: string) {
      if (pending) return pending.resolve()
      const query = new URL(url).searchParams
      nonce = query.get('nonce')!
      if (hostId) assert.equal(query.get('ext_agent_host_id'), hostId)
      hostId = query.get('ext_agent_host_id')!
      const callback = new URL(query.get('redirect_uri')!)
      assert.equal(callback.hostname, '127.0.0.1')
      assert.equal((await real(callback)).status, 400)
      callback.search = new URLSearchParams({ state: query.get('state')!, code: 'test', client_id: client }).toString()
      await real(callback)
    },
  }
  let accounts = new ChatGPTAccounts(file, host)
  assert.equal(await accounts.manage({ kind: 'login' }), 'ok')
  accounts = new ChatGPTAccounts(file, host)
  assert.deepEqual(accounts.status().models, [{ slug: 'alpha', name: 'Alpha' }])
  assert.equal(await accounts.access(client, 'beta'), undefined)
  sub = 'different'
  await assert.rejects(accounts.manage({ kind: 'login', client }))
  const now = Date.now()
  t.mock.method(Date, 'now', () => now + 3560000)
  assert.deepEqual(await Promise.all([accounts.access(client, 'alpha'), accounts.access(client, 'alpha')]), ['fresh', 'fresh'])
  assert.equal(rotations, 1)
  pending = Promise.withResolvers<void>()
  const interrupted = assert.rejects(accounts.manage({ kind: 'login', client }))
  await pending.promise
  assert.equal(await accounts.access(client, 'alpha'), 'fresh')
  assert.equal(await accounts.manage({ kind: 'logout', client }), 'local')
  await interrupted
  pending = undefined
  assert.ok(revoke)
  assert.equal(await accounts.access(client, 'alpha'), undefined)
  consent = false
  sub = 'one'
  assert.equal(await accounts.manage({ kind: 'login', client }), 'disabled')
  assert.equal(accounts.status().active, undefined)
  assert.equal(accounts.status().accounts[0]?.direct, false)
  assert.equal(await accounts.access(client, 'alpha'), undefined)
  assert.doesNotMatch(JSON.stringify(accounts.status()), /access_token|refresh_token|second/)
})

test('ChatGPT uses stateless Responses with namespaced tools and stops at a plan limit', async t => {
  const model = 'alpha'
  const client = new ModelClient(() => ({ provider: 'chatgpt', model, maxToolSteps: 4, reasoningEffort: 'off' }),
    () => 'unrelated', async () => 'test')
  let count = 0
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, 'https://api.openai.com/v1/responses')
    assert.equal(init.redirect, 'error')
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer test')
    const json = JSON.parse(String(init.body))
    assert.equal(json.store, false)
    assert.equal(json.stream, true)
    assert.equal(json.tools[0].type, 'namespace')
    assert.equal(json.max_output_tokens, undefined)
    if (++count > 1) return Response.json({ error: { code: 'subscription_sharing_usage_limit_exceeded' } },
      { status: 429, headers: { 'Retry-After': '300' } })
    return new Response([
      { type: 'response.output_text.delta', delta: 'hi' },
      { type: 'response.output_item.done', item: { type: 'function_call', call_id: 'c1', name: 'read', arguments: '{}' } },
      { type: 'response.completed', response: { usage: { input_tokens: 50, input_tokens_details: { cached_tokens: 20 }, output_tokens: 4 } } },
    ].map(data => 'data: ' + JSON.stringify(data) + '\n\n').join(''))
  })
  const request = () => Array.fromAsync(client.stream({ model, messages: [], tools: [{ name: 'read', description: 'read', parameters: {} }] }))
  const result = await request()
  assert.deepEqual(result.map(r => r.type), ['text-delta', 'block-end', 'usage', 'finish'])
  assert.deepEqual(result[2]?.usage, { inputTokens: 30, cacheReadTokens: 20, outputTokens: 4 })
  await assert.rejects(request(), /可重试时间/)
  assert.equal(count, 2)
})
