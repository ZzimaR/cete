import { executablePath } from './packed.mjs'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch } from './launch.mjs'
import { dismissChatGPTWelcome, installChatGPTFixture } from './chatgpt-fixture.mjs'
import { createDeliveryHost } from '../../../test/fixtures/delivery-runtime.mjs'
import * as native from '../lib/test-runtime.mjs'

const profile = mkdtempSync(join(tmpdir(), 'cete-usage-'))
const { store, runtime } = createDeliveryHost(native, join(profile, 'data'), async () => '')
const role = store.saveBot({ name: 'Moby', mode: 'agent' })
const session = store.createSession(role.id, { title: '订单分析' })
const now = new Date()
const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
const db = runtime.tasks.database
for (let i = 0; i < 365; i++) {
  if (i > 5 && i%4 === 1) continue
  for (const [j, model] of ['deepseek-official/deepseek-flash', 'openai/gpt-4.1-mini', 'anthropic/claude-sonnet-5-6'].entries()) {
    const amount = Math.floor((1.1 + Math.cos(i*i+j))*7893)
    db.prepare('INSERT INTO cete_usage(day,started,session,bot,kind,model,input,cached,output,cost,saved,missing) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(new Date(today - i*86400000).toISOString().slice(0,10), Date.now()-i*86400000, session.id, role.id,
        'agent', model, amount, 480, 211, .013, .002, 0)
  }
}
await runtime.dispose()
let app
try {
  app = await launch({ executablePath, args: ['--lang=zh-CN'],
    env: { ...process.env, DEEPSEEK_API_KEY: '', CETE_DESKTOP_PROFILE: profile } })
  const page = await app.firstWindow()
  page.setDefaultTimeout(9000)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  const shot = async name => {
    if (process.env.CETE_SHOTS) await page.screenshot({ path: join(process.env.CETE_SHOTS, name + '.png'), animations: 'disabled', scale: 'css' })
  }
  await page.locator('.cete_viewer').click()
  await page.getByText('用量与预算', { exact: true }).click()
  // Usage is a settings section, and the profile menu opens it directly.
  await page.getByRole('tab', { name: '用量与预算', selected: true }).waitFor()
  const days = page.locator('.cete_year button')
  await days.last().waitFor()
  assert.equal(await days.count(), 365)
  await page.getByRole('radio', { name: '累计' }).click()
  const bars = page.locator('.cete_usage_chart button')
  await bars.nth(29).waitFor()
  assert.equal(await bars.count(), 30)
  // Every bar is split by model, in the order and colors of the legend.
  assert.equal(await page.locator('.cete_usage_legend > span').count(), 3)
  assert.deepEqual(await bars.nth(29).locator('b').evaluateAll(parts => parts.map(part => part.dataset.series)), ['1', '2', '3'])
  await shot('usage')
  // Days stay square in a narrow window, where other buttons grow for touch.
  const size = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
  await page.setViewportSize({ width: 700, height: 760 })
  const day = await days.nth(363).evaluate(el => el.getBoundingClientRect().toJSON())
  assert.ok(Math.abs(day.width - day.height) < 1, 'Stretched day: ' + day.width + ' x ' + day.height)
  assert.equal(await page.locator('.cete_year_scroll').evaluate(el => Math.ceil(el.scrollLeft + el.clientWidth) >= el.scrollWidth), true, 'The latest days left the view')
  await shot('usage-narrow')
  await page.setViewportSize(size)
  await days.nth(363).click()
  await page.waitForFunction(() => document.querySelectorAll('.cete_usage_kpi_val')[2]?.textContent === '3')
  await page.getByRole('combobox', { name: '分组维度' }).selectOption('session')
  const jump = page.locator('.cete_usage_session')
  await jump.scrollIntoViewIfNeeded()
  await shot('ranking')
  await jump.click()
  await page.locator('.cete_usage').waitFor({ state: 'detached' })
  await page.getByText('订单分析', { exact: true }).first().waitFor()
  await page.locator('.cete_viewer').click()
  await page.locator('.cete_viewer_options button:has(kbd)').click()
  await page.getByRole('tab', { name: /^模型/ }).click()
  await page.getByRole('button', { name: '添加服务商' }).click()
  assert.equal(await page.evaluate(() => window.ceteDesktop.plan('chatgpt', { kind: 'install' })), 'ok')
  await page.locator('.cete_provider_tile').filter({ hasText: 'ChatGPT' }).click()
  const login = page.getByRole('button', { name: 'Continue with ChatGPT' })
  await login.waitFor()
  const usage = page.getByRole('link', { name: '管理用量' })
  assert.equal(await usage.count(), 0)
  await shot('account')
  await installChatGPTFixture(app, ['gpt-6.2-sol'])
  await login.click()
  await dismissChatGPTWelcome(page)
  await usage.waitFor()
  assert.equal(await login.count(), 0)
  await page.getByRole('tab', { name: '用量与预算' }).click()
  await page.locator('.cete_usage').waitFor()
  assert.equal(await usage.getAttribute('href'), 'https://chatgpt.com/settings/usage')
  assert.deepEqual(errors, [])
  console.log('Usage and account screens passed')
} finally {
  await app?.close()
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
}
