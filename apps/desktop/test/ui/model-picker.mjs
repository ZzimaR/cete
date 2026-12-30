// Use a local OAuth issuer and a balance fixture. No real model or account is contacted.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { mkdir } from 'node:fs/promises'
import { openApp } from './app.mjs'
import { connectChatGPT } from '../chatgpt-fixture.mjs'

for (const [language, colorScheme] of [['zh-CN', 'light'], ['en-US', 'dark']]) {
  const zh = language === 'zh-CN'
  const { app, page, close } = await openApp({ language, colorScheme, reducedMotion: 'reduce' })
  const shot = async name => {
    if (!process.env.CETE_VISUAL_DIR) return
    await mkdir(process.env.CETE_VISUAL_DIR, { recursive: true })
    await page.screenshot({ path: join(process.env.CETE_VISUAL_DIR, language + '-' + name + '.png'), animations: 'disabled' })
  }
  try {
    await page.evaluate(async () => {
      await window.ceteDesktop.saveSettings({ updateProvider: { id: 'deepseek-official', apiKey: 'sk-' + 'test'.repeat(6) } })
      await window.ceteDesktop.saveSettings({ upsertCustomProvider: { name: 'Strata', baseUrl: 'http://127.0.0.1:9',
        model: 'inkling-mini', models: ['inkling-mini'], enabled: ['inkling-mini'], protocol: 'openai', apiKey: 'fixture' } })
    })
    await connectChatGPT({ app, page }, ['gpt-6.2-sol','gpt-6.3-astra','gpt-6.1-terra','gpt-unknown'])
    await app.evaluate(({ ipcMain }) => {
      globalThis.quotaCalls = 0
      ipcMain.removeHandler('settings:plan-usage')
      ipcMain.handle('settings:plan-usage', (_, source) => {
        globalThis.quotaCalls++
        const resetAt = Date.now() + 3600000
        return source === 'codex' ? [{ group: 'codex', name: '10080', remaining: 38, resetAt }] :
          ['Gemini Models', 'Claude and GPT Models'].flatMap((group, i) => [
            { group, name: 'Five Hour Limit Remaining', remaining: i ? 100 : 86, resetAt },
            { group, name: 'Weekly Limit Remaining', remaining: i ? 70 : 12, resetAt: i ? undefined : resetAt + 86400000 },
          ])
      })
      const request = globalThis.fetch
      globalThis.balanceCalls = 0
      globalThis.fetch = async (url, options) => {
        if (url !== 'https://api.deepseek.com/user/balance') return request(url, options)
        globalThis.balanceCalls++
        return Response.json({ is_available: true, balance_infos: [{ currency: 'CNY', total_balance: '18.52' }] })
      }
    })
    const model = page.locator('.cete_model_edit')
    const effort = page.locator('.cete_effort_picker')
    const menu = page.locator('.cete_model_browser:popover-open[data-ready=true]')
    await model.getByText('GPT-6.2 Sol').waitFor()
    assert.match(await effort.innerText(), /Medium/)
    await model.click()
    const field = menu.getByRole('searchbox')
    await field.waitFor()
    await menu.getByRole('radio', { name: 'ChatGPT' }).click()
    assert.equal(await menu.locator('.cete_model_option').first().getAttribute('aria-label'), 'GPT-6.3 Astra')
    assert.equal(await menu.locator('.cete_model_group').count(), 1)
    assert.equal(await menu.locator('a').getAttribute('href'), 'https://chatgpt.com/settings/usage')
    await shot('chatgpt-models')
    await field.fill('astra')
    await field.press('Enter')
    await menu.waitFor({ state: 'hidden' })
    await model.getByText('GPT-6.3 Astra').waitFor()
    await effort.click()
    const slider = page.getByRole('slider')
    await slider.waitFor()
    assert.equal(await slider.getAttribute('max'), '4')
    await shot('effort')
    await page.locator('.cete_effort_stops').getByRole('button', { name: 'High', exact: true }).click()
    await slider.waitFor({ state: 'hidden' })
    assert.equal(await effort.innerText(), 'High')
    await effort.click()
    await slider.waitFor()
    await slider.press('End')
    await slider.press('Enter')
    await slider.waitFor({ state: 'hidden' })
    assert.equal(await effort.innerText(), 'Max')
    assert.equal(await app.evaluate(() => globalThis.quotaCalls), 0)
    if (process.platform === 'win32') {
      await page.locator('.cete_workspace_nav [data-page=plugins]').click()
      for (const name of ['Codex', 'Antigravity']) await page.getByRole('switch', { name, exact: true }).check()
      await page.locator('.cete_plan_usage').getByText('12%').waitFor()
      await shot('plan-settings')
    }
    await page.reload()
    await effort.getByText('Max').waitFor()
    await model.click()
    await field.waitFor()
    assert.equal(await field.inputValue(), '')
    assert.equal(await app.evaluate(() => globalThis.balanceCalls), 0)
    await menu.getByRole('button', { name: zh ? '查询余额' : 'Check balance' }).click()
    await menu.getByText('CNY 18.52').waitFor()
    assert.equal(await app.evaluate(() => globalThis.balanceCalls), 1)
    await page.mouse.move(5, 5)
    for (const width of [1360, 900, 640, 420]) {
      await page.setViewportSize({ width, height: 780 })
      await menu.evaluate(el => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
      assert.ok(await menu.evaluate(el => {
        const rect = el.getBoundingClientRect()
        return rect.left >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight && el.scrollWidth <= el.clientWidth + 1
      }), 'Picker fits at ' + width)
      await shot('picker-' + width)
      if (process.platform === 'win32' && (width === 900 || width === 420)) {
        const meter = menu.locator('.cete_quota button').filter({ hasText: 'Antigravity' })
        await meter.getByText('12%').waitFor()
        await meter.hover()
        await menu.getByText('Gemini Models').waitFor()
        await shot('limits-' + width)
        await page.mouse.move(5, 5)
        await menu.getByText('Gemini Models').waitFor({ state: 'hidden' })
        const codex = menu.locator('.cete_quota button').filter({ hasText: 'Codex' })
        await codex.focus()
        await menu.locator('.cete_quota_detail:visible').getByText('38%').waitFor()
        await codex.press('Escape')
        await field.focus()
      }
    }
    await field.fill('not-listed')
    await menu.getByText(zh ? '没有匹配的模型' : 'No matching models').waitFor()
    await field.fill('gpt-unknown')
    await field.press('Enter')
    await menu.waitFor({ state: 'hidden' })
    await model.getByText('gpt-unknown').waitFor()
    assert.equal(await effort.count(), 0)
    assert.equal(await app.evaluate(() => globalThis.chatGPTFixture.opens), 1)
    assert.deepEqual(await app.evaluate(() => globalThis.chatGPTFixture.unexpected), [])
    console.log(language, 'model filter, session effort, usage and balance OK')
  } catch (error) {
    await shot('model-failed')
    throw error
  } finally { await close() }
}
