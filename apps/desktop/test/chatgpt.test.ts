import './plan-fixture.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { createHash, generateKeyPairSync, randomUUID, sign } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { ChatGPTAccounts } from '../official/plans/chatgpt/accounts.ts'
import { listedModels } from '../official/plans/chatgpt/index.ts'
import { preferenceClass } from './preferences-fixture.ts'
import { ModelClient } from '../src/runtime/providers.ts'

const hostUrn = /^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

test('ChatGPT upgrades a legacy host before sign-in and keeps it across retries and restarts', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'cete-host-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'fixture')
  const accounts = [{ client: 'oaiapp_existing', name: 'ChatGPT', subject: 'one' }]
  writeFileSync(file, JSON.stringify({ host: Buffer.alloc(32).toString('base64url'), accounts }))
  const attempts: URLSearchParams[] = []
  const host = {
    seal: (s: string) => s, decrypt: (s: string) => s,
    async open(url: string) {
      const query = new URL(url).searchParams
      const saved = JSON.parse(readFileSync(file, 'utf8'))
      assert.deepEqual(saved.accounts, accounts)
      assert.match(saved.host, hostUrn)
      assert.equal(query.get('ext_agent_host_id'), saved.host)
      attempts.push(query)
      throw Error('browser closed')
    },
  }
  for (let i = 0; i < 2; i++) {
    const instance = new ChatGPTAccounts(file, host)
    await assert.rejects(instance.manage({ kind: 'login' }), { message: 'authorization' })
  }
  assert.equal(attempts[0]!.get('ext_agent_host_id'), attempts[1]!.get('ext_agent_host_id'))
  for (const key of ['state', 'nonce', 'code_challenge']) {
    assert.notEqual(attempts[0]!.get(key), attempts[1]!.get(key))
  }
})

test('loopback login binds registration, identity and grants, rotates once, and retains only the account after logout', { timeout: 15000 }, async t => {
  const dir = mkdtempSync(join(tmpdir(), 'cete-account-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const iss = 'https://auth.openai.com'
  const client = 'oaiapp_fixture'
  let aud: string | string[] = [client], azp: string | undefined
  let nonce = '', hostId = '', sub = 'one', rotations = 0, revoke = false, consent = true
  let callbackClient: string | undefined = client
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
    const claims = { iss, sub, aud, azp, nonce, exp: Date.now()/1000+300 }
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
      assert.match(hostId, hostUrn)
      const callback = new URL(query.get('redirect_uri')!)
      assert.equal(callback.hostname, '127.0.0.1')
      assert.equal((await real(callback)).status, 400)
      callback.search = new URLSearchParams({ state: query.get('state')!, code: 'test', ...(callbackClient && { client_id: callbackClient }) }).toString()
      await real(callback)
    },
  }
  let accounts = new ChatGPTAccounts(file, host)
  assert.equal(await accounts.manage({ kind: 'login' }), 'ok')
  accounts = new ChatGPTAccounts(file, host)
  assert.deepEqual(accounts.status().models, [{ slug: 'alpha', name: 'Alpha' }])
  assert.equal(await accounts.access(client, 'beta'), undefined)
  callbackClient = 'oaiapp_another_account'
  await assert.rejects(accounts.manage({ kind: 'login', client }), { message: 'authorization' })
  assert.equal(accounts.status().active, client)
  callbackClient = undefined // On reauthorization the callback may omit the client.
  aud = [client, 'other']
  azp = client
  assert.equal(await accounts.manage({ kind: 'login', client }), 'ok')
  azp = undefined
  for (const audience of [['other'], [client, 'other'], [], 'other']) {
    aud = audience
    await assert.rejects(accounts.manage({ kind: 'login', client }), { message: 'identity' })
  }
  aud = [client]
  azp = 'other'
  await assert.rejects(accounts.manage({ kind: 'login', client }))
  azp = undefined
  aud = client
  assert.equal(await accounts.manage({ kind: 'login', client }), 'ok')
  sub = 'different'
  await assert.rejects(accounts.manage({ kind: 'login', client }))
  const now = Date.now()
  t.mock.method(Date, 'now', () => now + 3560000)
  assert.deepEqual(await Promise.all([accounts.access(client, 'alpha'), accounts.access(client, 'alpha')]), ['fresh', 'fresh'])
  assert.equal(rotations, 1)
  pending = Promise.withResolvers<void>()
  const abandoned = assert.rejects(accounts.manage({ kind: 'login', client }), { message: 'authorization' })
  await pending.promise
  assert.equal(await accounts.manage({ kind: 'cancel' }), 'ok')
  await abandoned
  assert.equal(accounts.status().active, client)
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

test('A model list keeps the order of the account and says only what it can confirm', () => {
  assert.deepEqual(listedModels({ models: [
    { slug: 'beta', display_name: 'Beta', description: '  Quick work  ', visibility: 'list', service_tiers: [{ id: 'priority' }], context_window: 272000 },
    { slug: 'hidden', visibility: 'hide', service_tiers: [{ id: 'priority' }] },
    { slug: 'alpha', description: 7, visibility: 'list', service_tiers: [null, { id: 'flex' }] },
    { slug: 'plain', visibility: 'list', service_tiers: 'priority', context_window: '1M' },
  ] }), [
    { slug: 'beta', name: 'Beta', description: 'Quick work', fast: true, contextWindow: 272000 },
    { slug: 'alpha', name: 'alpha' }, { slug: 'plain', name: 'plain' },
  ])
})

test('An old model list is updated quietly, and a failure keeps the account as it was', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'cete-models-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'fixture')
  const host = { seal: (s: string) => s, decrypt: (s: string) => s, open: async () => assert.fail('Never opens the browser') }
  const load = (expires = Date.now() + 3600000) => {
    writeFileSync(file, JSON.stringify({ host: 'urn:uuid:' + randomUUID(), active: 'one', accounts: [{ client: 'one', subject: 's', name: 'n',
      tokens: { access: 'token', refresh: 'renewable', expires, direct: true }, models: [{ slug: 'alpha', name: 'Alpha' }] }] }))
    return new ChatGPTAccounts(file, host)
  }
  let requests = 0
  let reply = async () => Response.json({ models: [{ slug: 'alpha', display_name: 'Alpha', visibility: 'list', service_tiers: [{ id: 'priority' }] }] })
  t.mock.method(globalThis, 'fetch', async () => { requests++; return reply() })
  let accounts = load()
  assert.equal(await accounts.refreshModels(), true)
  assert.equal(accounts.status().models[0]?.fast, true)
  accounts = new ChatGPTAccounts(file, host)
  assert.equal(await accounts.refreshModels(), false)
  assert.equal(requests, 1)

  // Someone who signs out while the list loads stays signed out.
  accounts = load()
  const waiting = Promise.withResolvers<void>(), asked = Promise.withResolvers<void>()
  const answer = reply
  reply = async () => { asked.resolve(); await waiting.promise; return answer() }
  const slow = accounts.refreshModels()
  await asked.promise
  assert.equal(await accounts.access('one', 'alpha'), 'token')
  reply = async () => new Response('', { status: 400 })
  await accounts.manage({ kind: 'logout', client: 'one' })
  waiting.resolve()
  assert.equal(await slow, false)
  assert.deepEqual(accounts.status().models, [])

  for (const fail of [async () => new Response('', { status: 500 }), async () => { throw Error('offline') }, async () => Response.json({ models: [] })]) {
    reply = fail
    for (const expires of [undefined, 1]) {
      accounts = load(expires)
      assert.equal(await accounts.refreshModels(), false)
      assert.equal(accounts.status().active, 'one')
      assert.deepEqual(accounts.status().models, [{ slug: 'alpha', name: 'Alpha' }])
    }
  }
  reply = async () => Response.json({ error: 'invalid_grant' }, { status: 400 })
  accounts = load(1)
  assert.equal(await accounts.refreshModels(), true)
  assert.equal(accounts.status().accounts[0]?.signedIn, false)
})

test('Fast mode reaches Responses only for a model that offers it', async t => {
  const models = [{ slug: 'alpha', name: 'Alpha', fast: true }, { slug: 'beta', name: 'Beta' }]
  const client = new ModelClient(() => ({ provider: 'chatgpt', model: 'alpha', maxToolSteps: 4, reasoningEffort: 'off',
    providerModels: { chatgpt: ['alpha', 'beta'] }, planStates: { chatgpt: { accounts: [], active: 'one', models } } }), () => 'unrelated', async () => 'test')
  assert.deepEqual(client.listModels('chatgpt').map(item => item.fast), [true, undefined])
  const tiers: unknown[] = []
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body))
    tiers.push('service_tier' in body ? body.service_tier : 'absent')
    return new Response('data: {"type":"response.completed"}\n\n')
  })
  for (const [model, fast] of [['alpha', true], ['alpha', false], ['beta', true]] as const) {
    await Array.fromAsync(client.stream({ provider: 'chatgpt', model, messages: [], fast }))
  }
  assert.deepEqual(tiers, ['priority', 'absent', 'absent'])
})

test('ChatGPT uses stateless Responses with namespaced tools and stops at a plan limit', async t => {
  const model = 'alpha'
  const client = new ModelClient(() => ({ provider: 'chatgpt', model, maxToolSteps: 4, reasoningEffort: 'off', planStates: { chatgpt: { active: 'test', accounts: [], models: [] } } }),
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

test('ChatGPT discards legacy Off placeholders but remembers an explicit Off through restarts and model changes', async t => {
  const Preferences = await preferenceClass()
  const dir = mkdtempSync(join(tmpdir(), 'cete-legacy-effort-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const model = 'gpt-6.1-terra'
  const profiles = { chatgpt: { model, reasoningEffort: 'off' }, openai: { model: 'gpt-5.4', reasoningEffort: 'off' } }
  for (const provider of ['chatgpt', 'openai'] as const) {
    writeFileSync(join(dir, 'settings.json'), JSON.stringify({ provider, profiles, model: profiles[provider].model, reasoningEffort: 'off' }))
    const prefs = new Preferences(dir)
    assert.equal(prefs.publicSettings().reasoningEffort, provider === 'chatgpt' ? 'medium' : 'off')
    assert.equal(prefs.save({ provider: 'chatgpt' }).reasoningEffort, 'medium')
    assert.equal(new Preferences(dir).publicSettings().reasoningEffort, 'medium')
    prefs.save({ reasoningEffort: 'off' })
    assert.equal(new Preferences(dir).publicSettings().reasoningEffort, 'off')
    prefs.save({ model: 'fixture-unknown' })
    assert.equal(new Preferences(dir).save({ model }).reasoningEffort, 'off')
  }
})

test('ChatGPT models can be hidden, new ones appear, and the default stays', async t => {
  const Preferences = await preferenceClass()
  const dir = mkdtempSync(join(tmpdir(), 'cete-hidden-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  let slugs = ['one', 'two', 'three']
  const load = () => {
    const preferences = new Preferences(dir)
    preferences.planStates = () => ({ chatgpt: { accounts: [], active: 'fixture', models: slugs.map(slug => ({ slug, name: slug })) } })
    return preferences
  }
  const offered = (preferences = load()) => preferences.publicSettings().enabledModels.chatgpt
  const preferences = load()
  preferences.save({ updateProvider: { id: 'chatgpt', enabled: slugs } })
  assert.equal(preferences.publicSettings().model, 'one')
  preferences.save({ updateProvider: { id: 'chatgpt', enabled: ['one', 'three'] } })
  assert.deepEqual(offered(), ['one', 'three'])
  slugs = ['one', 'two', 'three', 'four']
  assert.deepEqual(offered(), ['one', 'three', 'four'])
  assert.deepEqual(load().publicSettings().providerModels.chatgpt, slugs)
  // Another account without the hidden model must not bring it back.
  slugs = ['one', 'four']
  load().save({ updateProvider: { id: 'chatgpt', enabled: ['one'] } })
  slugs = ['one', 'two', 'four']
  assert.deepEqual(offered(), ['one'])
  // Something can always be chosen.
  slugs = ['two', 'four']
  assert.deepEqual(offered(), slugs)
})

test('ChatGPT catalog names, saved efforts and per-turn overrides reach Responses without leaking API keys', async t => {
  const Preferences = await preferenceClass()
  const dir = mkdtempSync(join(tmpdir(), 'cete-effort-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const models = [
    { slug: 'gpt-6.2-sol', name: 'GPT-6.2 Sol' }, { slug: 'gpt-6.1-terra', name: 'GPT-6.1 Terra' },
    { slug: 'fixture-unknown', name: 'Other' }, { slug: 'gpt-5.5', name: 'GPT-5.5' },
  ]
  const ids = models.map(m => m.slug)
  const load = () => {
    const preferences = new Preferences(dir)
    preferences.planStates = () => ({ chatgpt: { accounts: [], active: 'fixture', models } })
    return preferences
  }
  let preferences = load()
  const selected = preferences.save({ updateProvider: { id: 'chatgpt', models: ids, enabled: ids } })
  assert.equal(selected.provider, 'chatgpt')
  assert.equal(selected.model, models[0]!.slug)
  assert.equal(selected.reasoningEffort, 'medium')
  const client = new ModelClient(() => preferences.publicSettings(), () => assert.fail('No API key'), async () => 'fixture-token')
  assert.deepEqual(client.listModels('chatgpt').map(({ id, name }) => ({ slug: id, name })), models)
  const info = (model: string) => client.resolveModelInfo('chatgpt', model).reasoning
  const levels = ['low', 'medium', 'high', 'xhigh', 'max']
  assert.deepEqual(info('gpt-6.2-sol')?.efforts.map(item => item.id), levels)
  assert.deepEqual(info('gpt-6.1-terra')?.efforts.map(item => item.id), ['off', ...levels])
  assert.equal(info('fixture-unknown'), undefined)
  const otherProvider = new ModelClient(() => ({ ...selected, provider: 'deepseek-official' }), () => '')
  assert.equal(otherProvider.resolveModelInfo('chatgpt', 'gpt-5.4-mini').reasoning?.defaultEffort, 'off')
  assert.equal(otherProvider.resolveModelInfo('chatgpt', 'gpt-6.1-terra').reasoning?.defaultEffort, 'medium')
  assert.deepEqual(info('gpt-5.6-sol')?.efforts.map(item => item.id), ['off', ...levels])
  assert.deepEqual(info('gpt-5.3-codex')?.efforts.map(item => item.id), ['low', 'medium', 'high', 'xhigh'])
  assert.equal(info('gpt-6.2-sol-experimental'), undefined)
  const bodies: { model: string; reasoning?: { effort: string } }[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, 'https://api.openai.com/v1/responses')
    assert.equal(init.redirect, 'error')
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer fixture-token')
    bodies.push(JSON.parse(String(init.body)))
    return new Response('data: {"type":"response.completed"}\n\n')
  })
  const check = async (model: string, expected?: string, reasoningEffort?: string) => {
    await Array.fromAsync(client.stream({ provider: 'chatgpt', model, messages: [], reasoningEffort }))
    const body = bodies.pop()!
    assert.equal(body.model, model)
    if (expected) assert.deepEqual(body.reasoning, { effort: expected })
    else assert.ok(!Object.hasOwn(body, 'reasoning'))
  }
  await check('gpt-6.2-sol', 'medium')
  await check('gpt-6.2-sol', 'medium', 'off')
  preferences.save({ reasoningEffort: 'high' })
  preferences = load()
  assert.equal(info('gpt-6.2-sol')?.defaultEffort, 'high')
  await check('gpt-6.2-sol', 'high')
  await check('gpt-6.2-sol', 'max', 'max')
  await check('gpt-5.5', 'xhigh', 'max')
  await check('fixture-unknown', undefined, 'max')
  preferences.save({ model: 'gpt-6.1-terra', reasoningEffort: 'off' })
  preferences = load()
  await check('gpt-6.1-terra', 'none')
  await check('gpt-6.1-terra', 'low', 'low')
  await check('gpt-6.2-sol', 'medium')
  preferences.save({ model: 'gpt-6.2-sol' })
  preferences.save({ model: 'fixture-unknown' })
  await check('gpt-6.1-terra', 'medium')
  assert.equal(preferences.save({ model: 'gpt-6.1-terra' }).reasoningEffort, 'medium')
})

test('the loopback page is local, private and distinguishes cancellation before token exchange', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'cete-callback-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const loopback = fetch
  let exchanges = 0
  t.mock.method(globalThis, 'fetch', async () => {
    exchanges++
    return Response.json({ error: 'invalid_grant' }, { status: 400 })
  })
  for (const [language, error, lang, title] of [
    ['zh-CN, en;q=0.8', '', 'zh-CN', '请返回 Cete'],
    ['zh;q=0.5, en-US', '', 'en', 'Return to Cete'],
    ['zh', 'access_denied', 'zh-CN', '已取消登录'],
    ['en', 'access_denied', 'en', 'Sign-in canceled'],
    ['fr', 'private_error', 'en', 'Sign-in incomplete'],
  ] as const) {
    const page = Promise.withResolvers<Response>()
    let state = ''
    const accounts = new ChatGPTAccounts(join(dir, 'fixture'), {
      seal: value => value, decrypt: value => value,
      async open(url) {
        const query = new URL(url).searchParams
        state = query.get('state')!
        const callback = new URL(query.get('redirect_uri')!)
        assert.equal(callback.hostname, '127.0.0.1')
        callback.search = new URLSearchParams({ state, client_id: 'oaiapp_private', code: 'private_code',
          ...(error && { error, error_description: 'private_description<script>' }) }).toString()
        page.resolve(loopback(callback, { headers: { 'Accept-Language': language }, redirect: 'error' }))
      },
    })
    await assert.rejects(accounts.manage({ kind: 'login' }), { message: error ? 'authorization' : 'exchange' })
    const response = await page.promise
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('content-type'), 'text/html; charset=utf-8')
    assert.equal(response.headers.get('referrer-policy'), 'no-referrer')
    assert.equal(response.headers.get('cache-control'), 'no-store')
    const html = await response.text()
    assert.ok(html.includes('<html lang="' + lang + '">'))
    assert.ok(html.includes('<h1>' + title + '</h1>'))
    assert.ok(state && !html.includes(state))
    assert.doesNotMatch(html, /private_|oaiapp_|access_denied|<script|<form|href=|src=|url\(|https?:|登录成功|signed in/i)
    const css = /<style>([\s\S]+)<\/style>/.exec(html)![1]!
    assert.match(css, /prefers-color-scheme:dark/)
    const hash = createHash('sha256').update(css).digest('base64')
    const policy = response.headers.get('content-security-policy')!
    for (const rule of ["default-src 'none'", "frame-ancestors 'none'", "form-action 'none'", "base-uri 'none'", "style-src 'sha256-" + hash + "'"]) {
      assert.ok(policy.includes(rule))
    }
    assert.doesNotMatch(policy, /unsafe-inline|unsafe-eval/)
  }
  assert.equal(exchanges, 2)
})
