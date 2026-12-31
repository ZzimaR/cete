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
      globalThis.asked = new Set()
      globalThis.antigravityProbe = async () => {
        if (globalThis.signedOut) return { status: 'unauthenticated' }
        return {
          status: 'ok',
          models: [{
            slug: 'gemini-4-neon', name: 'Gemini Neon',
            efforts: ['low', 'medium', 'high', 'xhigh'], defaultEffort: 'medium',
            variants: { low: 'gemini-4-neon-low', medium: 'gemini-4-neon-medium', high: 'gemini-4-neon-high', xhigh: 'gemini-4-neon-xhigh' },
            contextWindow: 1048576,
          }],
        }
      }
      ipcMain.removeHandler('settings:plan-usage')
      ipcMain.handle('settings:plan-usage', (_, source) => {
        globalThis.asked.add(source)
        if (source === 'antigravity' && globalThis.signedOut) return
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
        if (String(url).endsWith('/market/index.json')) {
          const base = { version: '1.0.0', sha256: 'a'.repeat(64), author: 'Cete' }
          return Response.json([
            { ...base, id: 'notes', name: 'Notes', description: 'Collect notes.', locales: { zh: { name: '笔记', description: '收集笔记。' } } },
            { ...base, id: 'forest', name: 'Forest', description: 'A forest theme.', locales: { zh: { description: '松林主题。' } } },
          ])
        }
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
    const box = () => menu.evaluate(el => { const { x, y, width, height } = el.getBoundingClientRect(); return [x, y, width, height].map(Math.round).join() })
    const opened = await box()
    await menu.getByRole('radio', { name: 'ChatGPT' }).click()
    // The account's own order, and a panel that keeps its place while the list gets shorter.
    assert.deepEqual(await menu.locator('.cete_model_option').evaluateAll(all => all.map(el => el.getAttribute('aria-label'))),
      ['GPT-6.2 Sol', 'GPT-6.3 Astra', 'GPT-6.1 Terra', 'gpt-unknown'])
    assert.equal(await box(), opened)
    assert.equal(await menu.locator('.cete_plan_in_use').count(), 0)
    await shot('chatgpt-models')
    // The strength opens the dial. Dragging it chooses another model together with its strength.
    const terra = menu.locator('.cete_model_row').filter({ hasText: 'GPT-6.1 Terra' })
    await terra.hover()
    const level = await terra.locator('.cete_model_level').boundingBox()
    assert.equal(await terra.locator('.cete_model_level').evaluate(el => getComputedStyle(el).cursor), 'pointer')
    await page.mouse.move(level.x + 40, level.y + 15)
    await page.mouse.down()
    const dial = menu.locator('.cete_effort_menu:popover-open[data-ready=true]')
    await dial.locator('.cete_effort_water svg').waitFor()
    await page.mouse.move(level.x + 40 + 54, level.y + 15, { steps: 4 })
    assert.match(await terra.locator('.cete_model_level').innerText(), /High/)
    assert.match(await dial.locator('.cete_effort_stops [aria-pressed=true]').innerText(), /High/)
    await shot('drag-level')
    await page.mouse.up()
    await menu.waitFor({ state: 'hidden' })
    await model.getByText('GPT-6.1 Terra').waitFor()
    await effort.getByText('High', { exact: true }).waitFor()
    await model.click()
    await field.waitFor()
    // A press leaves the dial open. Escape closes only the dial, and a new strength for the model in use keeps the list.
    const open = terra.locator('.cete_model_level')
    await open.click()
    await dial.waitFor()
    await page.keyboard.press('Escape')
    await dial.waitFor({ state: 'hidden' })
    await open.focus()
    await page.keyboard.press('Enter')
    await dial.getByRole('button', { name: 'Low', exact: true }).click()
    await dial.waitFor({ state: 'hidden' })
    await open.getByText('Low', { exact: true }).waitFor()
    assert.ok(await menu.isVisible())
    await field.fill('astra')
    await field.press('Enter')
    await menu.waitFor({ state: 'hidden' })
    await model.getByText('GPT-6.3 Astra').waitFor()
    await effort.click()
    const slider = page.getByRole('slider')
    await slider.waitFor()
    assert.equal(await slider.getAttribute('max'), '4')
    await shot('effort')
    const speed = page.getByRole('switch', { name: zh ? '快速模式' : 'Fast mode' })
    await speed.click()
    await effort.locator('.cete_fast_mark').waitFor()
    assert.ok(await speed.isChecked())
    await shot('fast')
    await page.locator('.cete_effort_stops').getByRole('button', { name: 'High', exact: true }).click()
    await effort.getByText('High', { exact: true }).waitFor()
    await page.waitForFunction(() => !document.querySelector('.cete_effort_track input')?.disabled)
    assert.ok(await slider.isVisible(), 'Effort popover stays open after choosing a level')
    await slider.focus()
    await slider.press('End')
    await slider.press('Enter')
    await effort.getByText('Max', { exact: true }).waitFor()
    await page.waitForFunction(() => !document.querySelector('.cete_effort_track input')?.disabled)
    assert.ok(await slider.isVisible(), 'Effort popover stays open after confirming with Enter')
    await page.mouse.click(10, 10)
    await slider.waitFor({ state: 'hidden' })
    if (process.platform === 'win32') {
      await page.locator('.cete_workspace_nav [data-page=plugins]').click()
      const panel = page.locator('.cete_extensions')
      const card = name => panel.getByRole('button', { name, exact: true })
      const connected = zh ? '已连接' : 'Connected'
      // Signing in was all ChatGPT needed. Antigravity is asked only after its own button.
      await card('ChatGPT').getByText(connected).waitFor()
      assert.equal(await app.evaluate(() => globalThis.asked.has('antigravity')), false)
      await card('ChatGPT').locator('.cete_chip').click()
      await panel.getByText('alex@example.test').waitFor()
      await panel.getByText(zh ? '剩余 38%' : '38% left').waitFor()
      await panel.getByText(/^\d+\.\d+\.\d+$/).waitFor()
      await shot('plugin-chatgpt')
      for (const slot of ['page', 'panel', 'dialog']) {
        await panel.locator('[data-view="' + slot + '"]').click()
        const frame = page.frameLocator('iframe.cete_plugin_view')
        await frame.getByRole('heading').waitFor({ timeout: 6000 })
        await frame.getByText('38%').waitFor()
        const isolated = await frame.locator('body').evaluate(async () => {
          let parentDenied = false, storageDenied = false, networkDenied = false
          try { void parent.document.title } catch { parentDenied = true }
          try { void localStorage.length } catch { storageDenied = true }
          try { await fetch('cete://app/guide.md') } catch { networkDenied = true }
          return [parentDenied, storageDenied, networkDenied, typeof window.ceteDesktop, typeof require, typeof process]
        })
        assert.deepEqual(isolated, [true, true, true, 'undefined', 'undefined', 'undefined'])
        await shot('plugin-' + slot)
        await page.locator(slot === 'dialog' ? '.cete_plugin_dialog .cete_modal_head button' : '.cete_plugin_surface > button').click()
        await page.locator('iframe.cete_plugin_view').waitFor({ state: 'detached' })
      }
      await panel.getByRole('button', { name: zh ? '返回插件列表' : 'All plugins' }).click()
      assert.equal(await card('Antigravity').count(), 0)
      const market = panel.getByRole('tab', { name: zh ? '插件市场' : 'Marketplace' })
      await market.click()
      const entry = card('Antigravity')
      await entry.waitFor()
      await card(zh ? '笔记' : 'Notes').waitFor()
      assert.equal(await panel.locator('.cete_plugin_grid').count(), 1)
      assert.equal(await card(zh ? '笔记' : 'Notes').locator('.cete_plugin_copy > span').innerText(), zh ? '收集笔记。' : 'Collect notes.')
      assert.equal(await card('Forest').locator('.cete_plugin_copy > span').innerText(), zh ? '松林主题。' : 'A forest theme.')
      assert.doesNotMatch(await entry.innerText(), /\d+\.\d+\.\d+/)
      await shot('plugin-market')
      // Hold the mouse down so the shared press animation has time to affect hit testing.
      for (const target of [entry.locator('.cete_provider_mark'), entry, entry.locator('.cete_plugin_copy > span')]) {
        await entry.scrollIntoViewIfNeeded()
        const { x, y, width, height } = await target.boundingBox()
        if (target === entry) await page.mouse.click(x + width - 5, y + height - 5, { delay: 150 })
        else await page.mouse.click(x + width / 2, y + height / 2, { delay: 150 })
        await panel.locator('.cete_plugin_detail').waitFor()
        await panel.getByRole('button', { name: zh ? '返回插件列表' : 'All plugins' }).click()
      }
      const install = async () => {
        await market.click()
        await entry.press('Enter')
        await panel.getByRole('button', { name: zh ? '安装' : 'Install', exact: true }).click()
        await panel.getByRole('button', { name: zh ? '连接 Antigravity' : 'Connect Antigravity' }).waitFor()
      }
      await install()
      await panel.getByRole('button', { name: zh ? '卸载' : 'Uninstall', exact: true }).click()
      await card('ChatGPT').getByText(connected).waitFor()
      assert.equal(await card('Antigravity').count(), 0)
      assert.equal(await page.evaluate(async () => (await window.ceteDesktop.getSettings()).planStates.antigravity), undefined)
      await install()
      const connect = panel.getByRole('button', { name: zh ? '连接 Antigravity' : 'Connect Antigravity' })
      await app.evaluate(() => { globalThis.signedOut = true })
      await connect.click()
      await panel.getByRole('alert').waitFor()
      await shot('plugin-refused')
      await app.evaluate(() => { globalThis.signedOut = false })
      await panel.getByRole('button', { name: zh ? '重新检测并连接' : 'Retry connection' }).click()
      await panel.getByText(zh ? '剩余 12%' : '12% left').waitFor()
      await panel.getByText(/^\d+\.\d+\.\d+$/).waitFor()
      await shot('plugin-usage')
      await panel.getByRole('button', { name: zh ? '返回插件列表' : 'All plugins' }).click()
      await card('Antigravity').getByText(connected).waitFor()
      await shot('plugins')
    }
    await page.reload()
    await effort.getByText('Max').waitFor()
    await effort.locator('.cete_fast_mark').waitFor()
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
        const agTab = menu.locator('.cete_rail_tab[data-tab="antigravity"][data-plan]')
        const badge = agTab.locator('.cete_plan_badge i')
        await badge.waitFor()
        const mask = () => badge.evaluate(el => decodeURIComponent(getComputedStyle(el).maskImage))
        assert.match(await mask(), /12%/)
        assert.doesNotMatch(await mask(), /@keyframes/)
        await page.emulateMedia({ reducedMotion: 'no-preference' })
        assert.match(await mask(), /@keyframes drift/)
        await page.emulateMedia({ reducedMotion: 'reduce' })
        await agTab.hover()
        await menu.getByText('Gemini Models').waitFor()
        await menu.locator('.cete_plan_detail:visible').getByText('12%').waitFor()
        await shot('limits-' + width)
        await page.mouse.move(5, 5)
        await menu.getByText('Gemini Models').waitFor({ state: 'hidden' })
        const codexTab = menu.locator('.cete_rail_tab[data-tab="chatgpt"][data-plan]')
        await codexTab.focus()
        await menu.locator('.cete_plan_detail:visible').getByText('38%').waitFor()
        await codexTab.press('Escape')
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
