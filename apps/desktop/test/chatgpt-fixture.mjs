import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { openSettings } from './ui/navigation.mjs'

// Keep the app's actual sign-in transaction, callback, signature checks and account persistence.
// Only the test issuer, browser and model catalog are simulated. Never send a prompt.
export async function installChatGPTFixture(app, models) {
  const dir = join(import.meta.dirname, '../official/channel')
  const releases = Object.fromEntries(readdirSync(dir).map(file => [file, readFileSync(join(dir, file)).toString('base64')]))
  await app.evaluate((_, files) => {
    const prior = globalThis.fetch
    globalThis.fetch = async (address, options) => {
      const base = 'https://raw.githubusercontent.com/ZzimaR/cete-plugins/main/channel/'
      if (!String(address).startsWith(base)) return prior(address, options)
      const file = files[address.slice(base.length)]
      if (!file || options.redirect !== 'error') throw Error('Unexpected package request')
      return new Response(Buffer.from(file, 'base64'))
    }
  }, releases)
  const page = await app.firstWindow()
  await page.evaluate(() => window.ceteDesktop.planCatalog())
  assert.equal(await page.evaluate(() => window.ceteDesktop.plan('chatgpt', { kind: 'install' })), 'ok')
  await app.evaluate(async ({ ipcMain, shell, safeStorage }, models) => {
    // A connected plan reads its limits by itself. Never ask the Codex app of this computer in a test.
    ipcMain.removeHandler('settings:plan-usage')
    ipcMain.handle('settings:plan-usage', () => undefined)
    const fixture = globalThis.chatGPTFixture = {
      models, account: 'alex', opens: 0, modelRequests: [], revoked: [], unexpected: [],
    }
    // Headless Linux may have no system keyring. Only opaque references leave test memory.
    if (!safeStorage.isEncryptionAvailable() ||
        (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')) {
      const vault = new Map()
      safeStorage.isEncryptionAvailable = () => true
      safeStorage.getSelectedStorageBackend = () => 'fixture'
      safeStorage.encryptString = value => {
        const id = crypto.randomUUID()
        vault.set(id, value)
        return Buffer.from(id)
      }
      safeStorage.decryptString = id => vault.get(id.toString())
    }
    const iss = 'https://auth.openai.com'
    const { publicKey, privateKey } = await crypto.subtle.generateKey({
      name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, hash: 'SHA-256', publicExponent: new Uint8Array([1, 0, 1]),
    }, false, ['sign', 'verify'])
    const key = await crypto.subtle.exportKey('jwk', publicKey)
    const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url')
    const request = globalThis.fetch
    const gate = Promise.withResolvers()
    fixture.release = gate.resolve
    let claims
    shell.openExternal = async url => {
      const { origin, pathname, searchParams: params } = new URL(url)
      if (origin !== iss || pathname !== '/api/accounts/authorize') throw Error('Unexpected browser target')
      const callback = new URL(params.get('redirect_uri'))
      if (callback.protocol !== 'http:' || callback.hostname !== '127.0.0.1' || callback.pathname !== '/auth/callback') throw Error('Expected loopback')
      const sub = fixture.account
      const aud = 'oaiapp_' + sub
      const requested = params.get('client_id')
      if (requested !== 'dynamic_agent_client' && requested !== aud) throw Error('Unexpected client')
      fixture.opens++
      claims = { iss, sub, aud, email: sub + '@example.test', nonce: params.get('nonce'), exp: Date.now() / 1000 + 300 }
      callback.search = new URLSearchParams({ state: params.get('state'), code: 'fixture', client_id: aud })
      if (fixture.hold) await gate.promise
      await request(callback, { redirect: 'error' })
    }
    globalThis.fetch = async (url, init) => {
      if (url === iss + '/.well-known/openid-configuration') return Response.json({
        issuer: iss, jwks_uri: iss + '/keys', revocation_endpoint: iss + '/revoke',
      })
      if (url === iss + '/keys') return Response.json({ keys: [{ ...key, kid: 'fixture' }] })
      if (url === iss + '/revoke') {
        fixture.revoked.push(init.body.get('client_id'))
        return new Response('', { status: fixture.revokeFailed ? 400 : 200 })
      }
      if (url === iss + '/api/accounts/oauth/token') {
        if (fixture.failed) return Response.json({ error: 'invalid_grant', error_description: 'private_fixture' }, { status: 400 })
        const body = encode({ alg: 'RS256', kid: 'fixture' }) + '.' + encode(claims)
        const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, Buffer.from(body))
        return Response.json({ id_token: body + '.' + Buffer.from(signature).toString('base64url'),
          access_token: 'fixture-' + claims.sub, refresh_token: 'fixture-refresh', expires_in: 3600,
          scope: fixture.disabled ? 'openid' : 'openid chatgpt.tokens.use.direct' })
      }
      if (url === 'https://api.openai.com/v1/models') {
        fixture.modelRequests.push(init.headers.Authorization)
        const names = { 'gpt-6.2-sol': 'GPT-6.2 Sol', 'gpt-6.3-astra': 'GPT-6.3 Astra', 'gpt-6.1-terra': 'GPT-6.1 Terra' }
        // Known models describe themselves and offer quicker replies. The others only have an ID.
        return Response.json({ models: fixture.models.map(slug => ({ slug, display_name: names[slug] ?? slug, visibility: 'list',
          ...(names[slug] && { description: 'Everyday work with a balance of speed and depth.', service_tiers: [{ id: 'priority', name: 'Fast' }] }) })) })
      }
      if (String(url).includes('/cete-plugins/main/channel/')) return request(url, init)
      fixture.unexpected.push(String(url))
      throw Error('Unexpected request in the ChatGPT fixture')
    }
  }, models)
}

export async function dismissChatGPTWelcome(page) {
  const welcome = page.locator('.cete_account_welcome')
  await welcome.getByRole('button', { name: /^(知道了|Got it)$/ }).click()
  await welcome.waitFor({ state: 'detached' })
}

export async function connectChatGPT({ app, page }, models = ['gpt-6.2-sol', 'gpt-6.3-astra']) {
  await installChatGPTFixture(app, models)
  await openSettings(page)
  await page.getByRole('tab', { name: /^(模型|Model)/ }).click()
  assert.equal(await page.evaluate(() => window.ceteDesktop.plan('chatgpt', { kind: 'login' })), 'ok')
  await dismissChatGPTWelcome(page)
  await page.evaluate(model => window.ceteDesktop.saveSettings({ provider: 'chatgpt', model }), models[0])
  await page.reload()
  await page.locator('.cete_shell').waitFor()
}
