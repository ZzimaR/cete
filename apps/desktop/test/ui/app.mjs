// Opens the built app with an empty profile of its own. The interface runs as users get it, and a suite may replace API answers.
import { mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { launch } from '../launch.mjs'
import { executablePath } from '../packed.mjs'

const require = createRequire(import.meta.url)
const direct = 'x-cete-direct'

export async function openApp({ language = 'zh-CN', width = 1360, height = 850, colorScheme = 'light', reducedMotion = 'no-preference', profile } = {}) {
  const temporary = !profile
  profile ??= mkdtempSync(join(tmpdir(), 'cete-ui-'))
  const [file, first] = process.env.CETE_TEST_PACKAGE === '1' ? [executablePath, []]
    : [require('electron'), [resolve(import.meta.dirname, '../../dist')]]
  const app = await launch({ executablePath: file,
    // A scaled display would also scale the wheel and round boxes differently on each machine.
    args: [...first, '--lang=' + language, '--force-device-scale-factor=1'],
    env: { ...process.env, DEEPSEEK_API_KEY: '', CETE_DESKTOP_PROFILE: profile } })
  const page = await app.firstWindow()
  page.setDefaultTimeout(10_000)
  await page.setViewportSize({ width, height })
  await page.emulateMedia({ colorScheme, reducedMotion })

  // Playwright cannot repeat a request to the app's own protocol, so the page asks again past the handlers.
  const { route, unroute } = page
  const wrapped = new Map()
  page.route = (url, handler, options) => {
    const own = (entry, request) => {
      if (request.headers()[direct]) return entry.continue()
      entry.fetch = async () => {
        const [url, method, body] = [request.url(), request.method(), request.postData() ?? undefined]
        const { status, json } = await page.evaluate(async ([url, init]) => {
          const response = await fetch(url, init)
          return { status: response.status, json: await response.json() }
        }, [url, { method, body, headers: { 'Content-Type': 'application/json', [direct]: '1' } }])
        return { status: () => status, json: async () => json }
      }
      return handler(entry, request)
    }
    wrapped.set(handler, own)
    return route.call(page, url, own, options)
  }
  page.unroute = (url, handler) => unroute.call(page, url, wrapped.get(handler) ?? handler)
  await page.locator('.cete_shell').waitFor({ timeout: 30_000 })
  // Requests to the app's own protocol are only seen by a page that loads with a handler in place.
  await page.route('**/api/cete/none', entry => entry.abort())
  await page.reload({ timeout: 30_000 })
  await page.locator('.cete_shell').waitFor({ timeout: 30_000 })

  return {
    app, page, command: [file, first], profile,
    /** Connects a model service, so agents can be asked. Without an address, nothing answers them. */
    connect: (origin = 'http://127.0.0.1:9', models = ['fixture']) => page.evaluate(([baseUrl, models]) => window.ceteDesktop.saveSettings({
      upsertCustomProvider: { name: 'Fixture', baseUrl, model: models[0], models, enabled: models, protocol: 'openai', apiKey: 'fixture-only-key' },
      activateCustomProvider: true,
    }), [origin + '/v1', models]),
    async close() {
      // A request still in flight must not fail a finished test.
      await page.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {})
      await app.close()
      if (temporary) rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
    },
  }
}

/** Adds the team template that several suites work with. */
export async function addCouncil(page) {
  await page.evaluate(async () => {
    const response = await fetch('/api/cete/starters', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: 'room-council' }),
    })
    if (!response.ok) throw Error('Could not add the council')
  })
  await page.reload({ timeout: 30_000 })
  await page.locator('.cete_shell').waitFor({ timeout: 30_000 })
}
