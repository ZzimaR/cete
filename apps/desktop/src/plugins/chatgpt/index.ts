import { readEffortInfo } from '@cete/contracts/reasoning.ts'
import { createHash, createPublicKey, randomBytes, randomUUID, verify } from 'node:crypto'
import { createServer } from 'node:http'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { FAST_TIER, type ChatGPTAction, type ChatGPTFailure, type ChatGPTState } from '@cete/contracts/desktop.ts'
import { validModel } from '@cete/contracts/providers.ts'
import { authorizationPage } from './authorization.ts'

const issuer = 'https://auth.openai.com'
const resource = 'https://api.openai.com/v1'
const permission = 'chatgpt.tokens.use.direct'
const opaque = () => randomBytes(32).toString('base64url')
const newHostId = () => 'urn:uuid:' + randomUUID()
type Tokens = { access: string; refresh?: string; expires: number; direct: boolean }
type Account = { client: string; subject: string; name: string; tokens?: Tokens; models?: ChatGPTState['models']; listedAt?: number }
type Registration = { host: string; active?: string; accounts: Account[] }
type Host = { open(url: string): Promise<void>; seal(value: string): string | undefined; decrypt(value: string): string }
type Grant = { access_token?: string; refresh_token?: string; expires_in?: number; id_token?: string; scope?: string; error?: string }

// Only report the failed step to the renderer. OAuth errors can contain credentials.
export class ChatGPTError extends Error {
  step: ChatGPTFailure
  constructor(step: ChatGPTFailure) {
    super(step)
    this.step = step
  }
}

async function atStep<T>(step: ChatGPTFailure, operation: () => Promise<T>) {
  try { return await operation() }
  catch (error) { throw error instanceof ChatGPTError ? error : new ChatGPTError(step) }
}

async function request(url: string, form?: Record<string, string>, token?: string) {
  return fetch(url, {
    redirect: 'error', signal: AbortSignal.timeout(15000),
    ...(form && { method: 'POST', body: new URLSearchParams(form) }),
    ...(token && { headers: { Authorization: 'Bearer ' + token } }),
  })
}

async function discovery() {
  const response = await request(issuer + '/.well-known/openid-configuration')
  if (!response.ok) throw Error()
  const config = await response.json() as { issuer: string; jwks_uri: string; revocation_endpoint: string }
  if (config.issuer !== issuer || new URL(config.jwks_uri).origin !== issuer ||
    new URL(config.revocation_endpoint).origin !== issuer) throw Error()
  return config
}

async function identity(token: string, client: string, nonce: string) {
  const parts = token.split('.')
  if (parts.length !== 3) throw Error()
  const decode = (part: string) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'))
  const { alg, kid } = decode(parts[0]!)
  if (alg !== 'RS256' || typeof kid !== 'string') throw Error()
  const response = await request((await discovery()).jwks_uri)
  if (!response.ok) throw Error()
  const { keys } = await response.json() as { keys: (import('node:crypto').JsonWebKey & { kid: string })[] }
  const key = keys.find(k => k.kid === kid && k.kty === 'RSA')
  if (!key || !verify('RSA-SHA256', Buffer.from(parts.slice(0,2).join('.')),
    createPublicKey({ format: 'jwk', key }), Buffer.from(parts[2]!, 'base64url'))) throw Error()
  const { iss, aud, azp, sub, email, exp, nonce: returned } = decode(parts[1]!)
  // A single audience can be encoded either as a string or as a one-element array.
  const audiences = Array.isArray(aud) ? aud : [aud]
  if (iss !== issuer || returned !== nonce || typeof sub !== 'string' || !sub ||
      typeof exp !== 'number' || exp * 1000 <= Date.now() ||
      !audiences.includes(client) || (audiences.length > 1 && azp !== client) ||
      (azp !== undefined && azp !== client)) throw Error()
  return { subject: sub, name: typeof email === 'string' ? email : 'ChatGPT' }
}

async function authorize(host: Host, hostId: string, signal: AbortSignal, account?: Account, agentName = 'Cete') {
  signal.throwIfAborted()
  const state = opaque(), nonce = opaque(), verifier = opaque()
  let redirect_uri = ''
  const callback = Promise.withResolvers<URLSearchParams>()
  const server = createServer((req, res) => {
    const url = URL.parse(req.url ?? '/', issuer)
    if (req.method !== 'GET' || url?.pathname !== '/auth/callback' || url.searchParams.get('state') !== state) {
      res.writeHead(400).end()
      return
    }
    const error = url.searchParams.get('error')
    authorizationPage(res, req.headers['accept-language'], error === 'access_denied' ? 'cancelled'
      : error !== null || !url.searchParams.get('code') ? 'failed' : 'received')
    callback.resolve(url.searchParams)
  })
  const cancel = () => callback.reject(Error())
  signal.addEventListener('abort', cancel, { once: true })
  const timer = setTimeout(cancel, 180000)
  try {
    server.once('error', callback.reject)
    server.listen(0, '127.0.0.1', () => {
      if (signal.aborted) return
      const address = server.address()
      if (!address || typeof address === 'string') return callback.reject(Error())
      redirect_uri = 'http://127.0.0.1:' + address.port + '/auth/callback'
      const query = new URLSearchParams({
        response_type: 'code', redirect_uri, state, nonce, resource, ext_agent_host_id: hostId,
        scope: 'openid profile email offline_access resource.invoke ' + permission,
        client_id: account?.client ?? 'dynamic_agent_client',
        ...(!account && { agent_name_hint: agentName }),
        ...(account?.tokens && !account.tokens.direct && { prompt: 'consent' }),
        code_challenge_method: 'S256', code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      })
      void host.open(issuer + '/api/accounts/authorize?' + query).catch(callback.reject)
    })
    const result = await callback.promise
    const code = result.get('code')
    const client = result.get('client_id') ?? account?.client
    if (result.has('error') || !code || !client || client === 'dynamic_agent_client' ||
        (account && account.client !== client) || !redirect_uri) throw Error()
    return { client, nonce, form: { grant_type: 'authorization_code', code, code_verifier: verifier,
      redirect_uri } }
  } finally {
    signal.removeEventListener('abort', cancel)
    clearTimeout(timer)
    server.close()
    server.closeAllConnections()
  }
}

async function exchange(client_id: string, form: Record<string,string>, previous?: Tokens) {
  const response = await request(issuer + '/api/accounts/oauth/token', { ...form, client_id, resource })
  const grant = await response.json() as Grant
  if (['invalid_grant','invalid_refresh_token','token_expired','refresh_token_expired','refresh_token_invalidated','refresh_token_reused'].includes(grant.error ?? '')) return
  const refresh = grant.refresh_token ?? previous?.refresh
  const direct = grant.scope?.split(' ').includes(permission) ?? previous?.direct ?? false
  if (!response.ok || !grant.access_token || !grant.expires_in || (direct && !refresh)) throw Error()
  return { id: grant.id_token, tokens: {
    access: grant.access_token, refresh, expires: Date.now() + grant.expires_in*1000,
    direct,
  } }
}

async function revoke(client_id: string, token: string) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await request((await discovery()).revocation_endpoint, { client_id, token, token_type_hint: 'refresh_token' })
      if (response.status < 500) return response.status === 200
    } catch {}
    if (!attempt) await delay(500)
  }
  return false
}

function positiveWindow(value: unknown): number | undefined {
  return Number.isSafeInteger(value) && Number(value) > 0 ? Number(value) : undefined
}

/** The models an account offers, in its own order. Everything but the ID is optional. */
export function listedModels(catalog: unknown): ChatGPTState['models'] {
  const { models } = catalog as { models: { slug: string; display_name?: unknown; description?: unknown; visibility: string
    service_tiers?: unknown; context_window?: unknown; max_context_window?: unknown; effective_context_window?: unknown; input_token_limit?: unknown }[] }
  return models.filter(m => m.visibility === 'list' && validModel('chatgpt', m.slug)).map(m => {
    const window = positiveWindow(m.context_window) ?? positiveWindow(m.max_context_window)
      ?? positiveWindow(m.effective_context_window) ?? positiveWindow(m.input_token_limit)
    return {
      ...readEffortInfo(m),
      slug: m.slug, name: typeof m.display_name === 'string' ? m.display_name : m.slug,
      ...(typeof m.description === 'string' && m.description.trim() ? { description: m.description.trim().slice(0, 160) } : {}),
      ...(Array.isArray(m.service_tiers) && m.service_tiers.some(tier => tier?.id === FAST_TIER) ? { fast: true } : {}),
      ...(window ? { contextWindow: window } : {}),
    }
  })
}

async function offeredModels(access: string) {
  const response = await request(resource + '/models', undefined, access)
  if (!response.ok) throw Error()
  const visible = listedModels(await response.json())
  if (!visible.length) throw Error()
  return visible
}

const listLifetime = 86400000

/** Only main owns the renewable credentials. Serialize rotation and account changes. */
export class ChatGPTAccounts {
  private data: Registration = { host: newHostId(), accounts: [] }
  private queue: Promise<unknown> = Promise.resolve()
  private file: string
  private host: Host
  private locked = false
  private pending?: AbortController
  private agentName: string
  private verifiedAt = 0

  constructor(file: string, host: Host, agentName = 'Cete') {
    this.file = file
    this.host = host
    this.agentName = agentName
    if (existsSync(file)) {
      try {
        this.data = JSON.parse(host.decrypt(readFileSync(file, 'utf8')))
        // Older builds used a raw 32-byte nonce. Persist its replacement before opening the browser.
        if (/^[A-Za-z0-9_-]{43}$/.test(this.data.host)) this.data.host = newHostId()
      } catch { this.locked = true }
    }
  }

  private save() {
    try {
      if (this.locked) throw Error()
      const sealed = this.host.seal(JSON.stringify(this.data))
      if (!sealed) throw Error()
      writeFileSync(this.file + '.tmp', sealed, { mode: 0o600 })
      renameSync(this.file + '.tmp', this.file)
    } catch { throw new ChatGPTError('storage') }
  }

  status(): ChatGPTState {
    const current = this.data.accounts.find(a => a.client === this.data.active)
    return {
      accounts: this.data.accounts.map(({ client, name, tokens }) => ({ client, name, signedIn: !!tokens, direct: !!tokens?.direct })),
      active: current?.tokens?.direct ? current.client : undefined,
      models: current?.tokens?.direct ? current.models ?? [] : [],
    }
  }

  private enqueue<T>(job: () => Promise<T>) {
    const result = this.queue.then(job)
    this.queue = result.catch(() => {})
    return result
  }

  private async renew(account: Account) {
    const old = account.tokens
    if (!old?.direct || !old.refresh) return
    if (old.expires - Date.now() > 60000) return old.access
    const grant = await exchange(account.client, { grant_type: 'refresh_token', refresh_token: old.refresh }, old)
    account.tokens = grant?.tokens
    this.save()
    return account.tokens?.direct ? account.tokens.access : undefined
  }

  access(client: string, model: string) {
    return this.enqueue(async () => {
      const account = this.data.accounts.find(a => a.client === client)
      if (this.data.active !== client || !account?.models?.some(m => m.slug === model)) return
      return this.renew(account)
    })
  }

  /**
   * Quietly verify the active ChatGPT session when the user returns to Cete (throttled),
   * so an authorization revoked in the browser is reflected before the next prompt fails.
   */
  async verifyActive(minIntervalMs = 30_000): Promise<'ok' | 'revoked' | 'skipped'> {
    const current = () => this.data.accounts.find(a => a.client === this.data.active)
    const account = current()
    if (!account?.tokens?.direct || Date.now() - this.verifiedAt < minIntervalMs) return 'skipped'
    this.verifiedAt = Date.now()
    let access: string | undefined
    try {
      access = await this.enqueue(() => this.renew(account))
    } catch {
      return 'skipped'
    }
    if (!access) {
      return await this.enqueue(async () => {
        if (current() !== account) return 'skipped' as const
        delete account.tokens
        delete account.models
        delete account.listedAt
        if (this.data.active === account.client) delete this.data.active
        this.save()
        return 'revoked' as const
      })
    }
    try {
      const response = await request(resource + '/models', undefined, access)
      if (response.status === 401 || response.status === 403) {
        return await this.enqueue(async () => {
          if (current() !== account) return 'skipped' as const
          delete account.tokens
          delete account.models
          delete account.listedAt
          if (this.data.active === account.client) delete this.data.active
          this.save()
          return 'revoked' as const
        })
      }
      return response.ok ? 'ok' : 'skipped'
    } catch {
      return 'skipped'
    }
  }

  /** Update an old or incomplete model list without asking anything. Resolves to whether the account changed. */
  async refreshModels() {
    const current = () => this.data.accounts.find(a => a.client === this.data.active)
    const account = current()
    if (!account?.tokens?.direct || (account.listedAt ?? 0) > Date.now() - listLifetime) return false
    try {
      const access = await this.enqueue(() => this.renew(account))
      if (!access) return true
      // Read the list outside the queue, so a slow reply never holds up a conversation that needs a token.
      const models = await offeredModels(access)
      return await this.enqueue(async () => {
        if (current() !== account || !account.tokens?.direct) return false
        const changed = JSON.stringify(models) !== JSON.stringify(account.models)
        Object.assign(account, { models, listedAt: Date.now() })
        this.save()
        return changed
      })
    } catch { return false }
  }

  // Waiting for the browser must not hold up token refresh for the active conversation.
  private async signIn(client?: string) {
    const pending = this.pending = new AbortController()
    try {
      const selected = await this.enqueue(async () => {
        const account = this.data.accounts.find(a => a.client === client)
        if (client !== undefined && !account) throw Error()
        this.save()
        return account
      })
      const login = await authorize(this.host, this.data.host, pending.signal, selected, this.agentName)
      pending.signal.throwIfAborted()
      return login
    } finally {
      if (this.pending === pending) this.pending = undefined
    }
  }

  async manage(action: ChatGPTAction) {
    this.pending?.abort()
    if (action.kind === 'cancel') return 'ok'
    const login = action.kind === 'login' ? await atStep('authorization', () => this.signIn(action.client)) : undefined
    return this.enqueue(async () => {
      let account = this.data.accounts.find(a => a.client === action.client)
      if (action.kind === 'logout' && account?.tokens) {
        const ok = account.tokens.refresh && await revoke(account.client, account.tokens.refresh)
        delete account.tokens
        delete account.models
        delete account.listedAt
        if (this.data.active === account.client) delete this.data.active
        this.save()
        return ok ? 'ok' : 'local'
      }
      if (login) {
        const { client, form, nonce } = login
        const grant = await atStep('exchange', () => exchange(client, form))
        const id = grant?.id
        if (!id) throw new ChatGPTError('exchange')
        const info = await atStep('identity', () => identity(id, client, nonce))
        const existing = this.data.accounts.find(a => a.client === client)
        if (existing && existing.subject !== info.subject) throw new ChatGPTError('identity')
        // Deduplicate if the same OpenAI subject was re-registered under a new dynamic client.
        const duplicates = this.data.accounts.filter(a => a.client !== client && a.subject === info.subject)
        for (const dup of duplicates) {
          if (dup.tokens?.refresh) void revoke(dup.client, dup.tokens.refresh).catch(() => {})
        }
        account = { client, ...info, tokens: grant.tokens }
        this.data.accounts = [...this.data.accounts.filter(a => a !== existing && a.subject !== info.subject), account]
        if (this.data.active === client) delete this.data.active
        this.save()
        if (!grant.tokens.direct) return 'disabled'
      } else if (action.kind !== 'select' || !account) throw Error()
      const selected = account
      const access = await atStep('exchange', () => this.renew(selected))
      if (!access) throw new ChatGPTError('exchange')
      account.models = await atStep('models', () => offeredModels(access))
      account.listedAt = Date.now()
      this.data.active = account.client
      this.save()
      return 'ok'
    })
  }
}
