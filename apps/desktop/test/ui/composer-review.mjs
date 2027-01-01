// Exercise a real renderer with recorded usage and an intercepted compaction, without model calls.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { addCouncil, openApp } from './app.mjs'

async function check(language) {
  const zh = language === 'zh-CN'
  const { page, connect, close } = await openApp({ language, width: 1360, height: 850, reducedMotion: 'reduce' })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  const shot = async name => {
    if (process.env.CETE_VISUAL_DIR) await page.screenshot({ path: join(process.env.CETE_VISUAL_DIR,
      'composer-' + language + '-' + name + '.png'), animations: 'disabled' })
  }
  try {
    await connect()
    await addCouncil(page)
    const bot = await page.evaluate(async () => (await (await fetch('/api/cete/bots')).json()).bots.find(b => b.name === 'Moby'))
    const prompts = zh ? ['调研会员的复购情况。', '与去年相比呢？', '把这些数据整理成图表。'] :
      ['Look at repeat purchases among members.', 'How does that compare with last year?', 'Plot those results.']
    const replies = zh ? ['十月的复购率为 24%，十一月为 27%。', '比去年同期高 4 个百分点。', '可以用两条折线对比每月的复购趋势，标明促销活动的日期。'] :
      ['Repeat purchases rose from 24% in October to 27% in November.', 'That is four percentage points above last year.', 'Two lines can compare monthly trends. Mark promotion dates on the time axis.']
    const usage = { contextTokens: 52000, contextWindow: 64000, inputTokens: 52000, outputTokens: 420,
      promptEstimate: { system: 4400, memory: 1100, skills: 500, conversation: 46000 } }
    const messages = prompts.flatMap((text, i) => [
      { id: 'p' + i, seq: i * 2 + 1, role: 'user', text, status: 'done', timestampMs: Date.now() },
      { id: 'r' + i, seq: i * 2 + 2, role: 'bot', text: replies[i], senderId: bot.id, senderName: bot.name, usage,
        status: 'done', timestampMs: Date.now() },
    ])
    await page.route('**/api/cete/messages?*', async route => {
      if (new URL(route.request().url()).searchParams.get('botId') !== bot.id) return route.continue()
      await route.fulfill({ json: { ok: true, messages, hasMore: false, total: messages.length } })
    })
    let summarized = 0
    await page.route('**/api/cete/compact*', async route => {
      const request = route.request().postDataJSON()
      assert.equal(request.botId, bot.id)
      assert.equal(request.keepRecent, 3)
      summarized++
      await route.fulfill({ json: { ok: true, summarizedNow: 3, compaction: {
        summary: 'Three prior messages', summarizedCount: 3, upToSeq: 3, createdAtMs: Date.now() } } })
    })
    await page.locator('.cete_item_name').getByText('Moby', { exact: true }).click()
    await page.getByText(replies[2], { exact: true }).first().waitFor()
    const input = page.locator('.cete_composer_input')
    const quotes = page.getByRole('button', { name: zh ? '引用回复' : 'Reply / Quote', exact: true })
    for (const index of [1, 3, 5]) await quotes.nth(index).click()
    assert.equal(await page.locator('.cete_reply_bar').count(), 3)
    const draft = zh ? '复购率月报' : 'Monthly retention'
    await input.fill(draft)
    await input.press('End')
    const meter = page.locator('.cete_meter')
    await meter.click()
    const card = page.locator('.cete_meter_card')
    await card.waitFor()
    assert.match(await card.innerText(), /52,000 \/ 64,000/)
    assert.match(await card.innerText(), /81.3%/)
    await shot('context')
    await page.keyboard.press('Escape')
    await input.focus()
    await shot('quotes')
    await input.press('ControlOrMeta+a')
    await input.press('ControlOrMeta+b')
    assert.equal(await input.inputValue(), '**' + draft + '**')
    await input.press('ControlOrMeta+z')
    assert.equal(await input.inputValue(), draft)
    await input.press('ControlOrMeta+a')
    await input.press('ControlOrMeta+b')
    await input.press('ControlOrMeta+b')
    assert.equal(await input.inputValue(), draft)
    await input.press('ControlOrMeta+i')
    assert.equal(await input.inputValue(), '*' + draft + '*')
    await input.press('ControlOrMeta+i')
    await input.press('ControlOrMeta+e')
    assert.equal(await input.inputValue(), '`' + draft + '`')
    await input.fill('## ' + draft + '\n\n- [x] ' + replies[0] + '\n- [ ] ' + replies[1])
    await input.press('End')
    const checklist = await input.inputValue()
    await input.press('Shift+Enter')
    assert.ok((await input.inputValue()).endsWith('\n- [ ] '))
    await input.press('ControlOrMeta+z')
    assert.equal(await input.inputValue(), checklist)
    await input.press('End')
    await input.press('Shift+Enter')
    await input.press('Shift+Enter')
    const original = await input.inputValue()
    assert.equal(original, checklist + '\n')
    await input.evaluate(el => el.setSelectionRange(3, 7, 'backward'))
    await page.getByRole('button', { name: zh ? '消息工具' : 'Message tools' }).click()
    await shot('tools')
    await page.getByText(zh ? '格式与预览' : 'Format and preview', { exact: true }).click()
    const editor = page.locator('.cete_draft_editor')
    await editor.locator('.cete_md').getByText(draft, { exact: true }).waitFor()
    const source = editor.locator('textarea')
    const selection = el => [el.selectionStart, el.selectionEnd, el.selectionDirection]
    assert.deepEqual(await source.evaluate(selection), [3, 7, 'backward'])
    await source.evaluate(el => el.setSelectionRange(5, 8, 'forward'))
    await source.press('ControlOrMeta+Shift+p')
    await editor.waitFor({ state: 'hidden' })
    await page.waitForFunction(() => document.activeElement === document.querySelector('.cete_composer_input'))
    assert.deepEqual(await input.evaluate(selection), [5, 8, 'forward'])
    await input.press('ControlOrMeta+Shift+p')
    await source.waitFor()
    assert.deepEqual(await source.evaluate(selection), [5, 8, 'forward'])
    await source.fill(draft)
    await source.press('ControlOrMeta+a')
    const bold = editor.getByRole('button', { name: zh ? '加粗' : 'Bold', exact: true })
    await bold.click()
    assert.equal(await source.inputValue(), '**' + draft + '**')
    await source.press('ControlOrMeta+z')
    assert.equal(await source.inputValue(), draft)
    await source.press('ControlOrMeta+a')
    await bold.click()
    await bold.click()
    assert.equal(await source.inputValue(), draft)
    await source.press('End')
    await source.press('Enter')
    assert.equal(await source.inputValue(), draft + '\n')
    await source.fill(original + '\n\n**Moby**')
    await editor.locator('.cete_md strong').filter({ hasText: 'Moby' }).waitFor()
    await source.fill(original)
    await page.mouse.move(20, 300)
    await shot('preview')
    for (const width of [900, 640]) {
      await page.setViewportSize({ width, height: 760 })
      assert.ok(await editor.evaluate(el => el.scrollWidth <= el.clientWidth))
    }
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.setViewportSize({ width: 420, height: 700 })
    assert.ok(await editor.evaluate(el => el.scrollWidth <= el.clientWidth))
    assert.ok(await editor.locator('.cete_md_task input').first().evaluate(el =>
      el.getBoundingClientRect().left >= el.closest('.cete_md').getBoundingClientRect().left))
    await shot('preview-dark')
    await page.keyboard.press('Escape')
    assert.equal(await input.inputValue(), original)
    await meter.click()
    await card.waitFor()
    assert.ok(await card.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().top > 50))
    await shot('context-dark')
    await card.getByRole('button', { name: zh ? '整理较早的内容' : 'Summarize earlier messages' }).click()
    await page.locator('.cete_compact_bar').getByText('Three prior messages').waitFor({ state: 'attached' })
    assert.equal(summarized, 1)
    assert.equal(await input.inputValue(), original)
    await page.locator('.cete_reply_bar_close').first().click()
    assert.equal(await page.locator('.cete_reply_bar').count(), 2)
    await page.locator('.cete_scroll').hover()
    await page.mouse.wheel(0, -900)
    const jump = page.locator('.cete_jump')
    await jump.waitFor()
    assert.ok(await jump.evaluate(el =>
      el.getBoundingClientRect().bottom <= document.querySelector('.cete_composer').getBoundingClientRect().top))
    await shot('quotes-dark')
    await jump.click()
    await jump.waitFor({ state: 'detached' })
    assert.equal(await input.inputValue(), original)
    assert.deepEqual(errors, [])
  } catch (error) {
    await shot('failure')
    console.error(errors, await page.locator('.cete_shell').innerText())
    throw error
  } finally { await close() }
}

await check('zh-CN')
await check('en-US')
