// Exercise the actual reply renderer, its streaming state, and the two room panels.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { addCouncil, openApp } from './app.mjs'
import { openSection } from './navigation.mjs'

const report = [
  '## 结账体验对比',
  '新版结账页的完成率从 **68% 提高到 76%**。移动端的变化最明显。',
  '',
  '| 设备 | 旧版 | 新版 | 变化 |',
  '| :--- | ---: | ---: | ---: |',
  '| 桌面 | 72% | 76% | +4 pp |',
  '| 移动 | 64% | 76% | +12 pp |',
  '',
  '> 两组各有 2,000 次访问。按用户去重，仅统计首次结账。',
  '',
  '### 计算方法',
  '两组的相对增幅为 $\\frac{76-68}{68}\\approx11.8\\%$，可按以下方法复算。',
  '~~~ts',
  'const lift = (before: number, after: number) => (after - before) / before',
  'console.log(lift(0.68, 0.76))',
  '~~~',
  '- [x] 核对分组和样本量',
  '  1. 检查重复事件',
  '  - 剔除测试账号',
  '- [ ] 按支付方式对比 [原始数据](https://example.org/checkout)',
].join('\n')
const token = 'A'.repeat(220)
const english = [
  '## Checkout experiment',
  'The completion rate rose from **68% to 76%**. Both cohorts had 2,000 unique visitors.',
  '',
  '| Cohort | Visitors | Orders | Conversion |',
  '| :--- | ---: | ---: | ---: |',
  '| Control | 2,000 | 1,360 | 68% |',
  '| New flow | 2,000 | 1,520 | 76% |',
  '',
  '> The largest improvement came from mobile checkout.',
  '',
  '### Reproduce the result',
  'Use `lift` for the relative increase. Keep `$$example$$` inside code.',
  '$$\\text{lift} = \\frac{0.76 - 0.68}{0.68} \\approx 11.8\\%$$',
  '~~~ts',
  'const lift = (baseline: number, current: number) => (current - baseline) / baseline',
  '~~~',
  '- [x] Check cohort sizes',
  '- [ ] Compare payment methods in the [source data](https://example.org/checkout)',
].join('\n')
const stress = [
  '## 边界情况',
  '| 表达式 | 值 | 字段 | 备注 |',
  '| --- | --- | --- | --- |',
  '| `a|b` | x\\|y | 订单 | 通过 |',
  '- 保留下一行 `x|y`',
  '[**https://example.org**](https://example.org/checkout) [blocked](javascript:noop) <img src=x onerror=alert()>',
  '`' + token + '`',
  '$$' + 'x+'.repeat(60) + '1$$',
  '$' + 'a+'.repeat(60) + '1$',
  '~~~javascript',
  '~~~not-a-fence',
  'const token = "' + token + '"',
  '~~~',
].join('\n')
const desktop = { width: 1360, height: 960 }
const { page, close, connect } = await openApp({ ...desktop, reducedMotion: 'reduce' })
const errors = []
page.on('pageerror', error => errors.push(error.message))
const shell = page.locator('.cete_shell')
const body = shell.locator('.cete_turn_body .cete_md').first()
async function capture(name) {
  if (process.env.CETE_VISUAL_DIR) {
    await page.mouse.move(2, 2)
    await page.screenshot({ path: join(process.env.CETE_VISUAL_DIR, name + '.png'), animations: 'disabled' })
  }
}
async function checkWidths() {
  const overflow = await shell.locator('.cete_turn_body, .cete_md, .cete_work, .cete_product_body, .cete_task_result, .cete_timeline, .cete_code_pre[data-wrap=true]')
    .evaluateAll(nodes => nodes.filter(n => n.clientWidth && n.scrollWidth > n.clientWidth + 1).map(n => [n.className, n.clientWidth, n.scrollWidth]))
  assert.deepEqual(overflow, [])
  const misaligned = await shell.locator('.cete_md_task:visible').evaluateAll(rows => rows.filter(row => {
    const bounds = node => node.getBoundingClientRect()
    const label = bounds(row.querySelector(':scope > span'))
    const box = bounds(row.querySelector('input'))
    return box.left < bounds(row.closest('.cete_md')).left - 1 || box.right > label.left ||
      Array.from(row.querySelectorAll(':scope > :is(ul,ol)')).some(list => bounds(list).top < label.bottom)
  }).map(row => row.textContent))
  assert.deepEqual(misaligned, [])
}
try {
  await connect()
  await addCouncil(page)
  const bots = await page.evaluate(async () => (await (await fetch('/api/cete/bots')).json()).bots)
  const moby = bots.find(bot => bot.name === 'Moby')
  const orca = bots.find(bot => bot.name === 'Orca')
  const room = bots.find(bot => bot.name === '鲸群议会')
  const now = Date.now()
  const task = { id: 'task-checkout', ownerId: moby.id, ownerName: moby.name, requesterId: orca.id, requesterName: orca.name,
    conversationId: room.id, conversationName: room.name, status: 'completed', mode: 'async', objective: '核对结账数据',
    createdAtMs: now - 60_000, updatedAtMs: now, completedAtMs: now, result: report,
    acceptance: { criteria: [], maxReworks: 0, reworks: [], evidence: '- 核对订单\n  1. 排除测试账号' } }
  await page.route('**/api/cete/tasks*', route => route.fulfill({ json: { ok: true, tasks: [task], more: false, activeCount: 0 } }))
  await page.route('**/api/cete/messages?*', route => {
    const id = new URL(route.request().url()).searchParams.get('botId')
    const bot = bots.find(b => b.id === id)
    if (!bot) return route.continue()
    const text = bot.id === orca.id ? stress : bot.name === 'Lumi' ? english : report
    return route.fulfill({ json: { ok: true, hasMore: false, messages: [
      { id: 'ask-' + id, seq: 1, role: 'user', text: bot.name === 'Lumi' ? 'Compare the checkout flows and show your calculation.' : '对比两版结账页的完成率，列出计算方式和后续检查项。', timestampMs: now - 60_000, status: 'done' },
      { id: 'reply-' + id, seq: 2, role: 'bot', senderId: bot.id === room.id ? moby.id : bot.id, text, timestampMs: now, status: 'done' },
    ] } })
  })
  await page.reload()
  const select = bot => shell.locator('.cete_item').filter({ has: page.getByText(bot.name, { exact: true }) }).click()
  await select(moby)
  await body.getByRole('heading', { name: '结账体验对比' }).waitFor()
  assert.equal(await body.locator('blockquote').count(), 1)
  assert.equal(await body.locator('math').count(), 1)
  assert.equal(await body.locator('li.cete_md_task > :is(ol,ul)').count(), 2)
  assert.equal(await body.locator('pre').count(), 1)
  for (const colorScheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme })
    await checkWidths()
    await capture('rich-reply-' + colorScheme)
  }
  await page.setViewportSize({ width: 420, height: 1020 })
  await checkWidths()
  await capture('rich-narrow')
  await page.setViewportSize(desktop)
  await page.emulateMedia({ colorScheme: 'light' })
  await select(room)
  await shell.getByRole('button', { name: '侧面板', exact: true }).click()
  await openSection(page, '成果')
  const product = shell.locator('.cete_product')
  await product.waitFor()
  assert.doesNotMatch(await product.locator('.cete_product_meta small').first().innerText(), /[|*#]/)
  if (await product.locator('.cete_product_toggle').getAttribute('aria-expanded') !== 'true') await product.locator('.cete_product_toggle').click()
  await product.locator('.cete_work_text summary').first().click()
  await product.locator('table').waitFor()
  await checkWidths()
  await capture('rich-delivery')
  await openSection(page, '流程')
  await shell.locator('.cete_work .cete_work_text summary').first().click()
  await shell.locator('.cete_work .cete_md table').waitFor()
  assert.equal(await shell.locator('.cete_timeline_events .cete_md li').last().evaluate(el => getComputedStyle(el, '::before').content), 'none')
  await checkWidths()
  await shell.getByRole('button', { name: '侧面板', exact: true }).click()
  await shell.locator('.cete_nav_inbox_btn').click()
  await page.setViewportSize({ width: desktop.width, height: 1080 })
  await shell.locator('.cete_tasks_head [role=tab]').first().click()
  await shell.locator('.cete_timeline_toggle').click()
  await shell.locator('.cete_task_result table').waitFor()
  await checkWidths()
  await capture('rich-task')
  await page.setViewportSize({ width: 390, height: 820 })
  await checkWidths()
  await page.setViewportSize(desktop)
  await select(orca)
  await body.getByText('边界情况').waitFor()
  assert.deepEqual(await body.locator('td').allTextContents(), ['a|b', 'x|y', '订单', '通过'])
  assert.equal(await body.locator('li').count(), 1)
  assert.equal(await body.locator('img, script, a a, a[href^="javascript:"]').count(), 0)
  assert.deepEqual(await body.locator('a').evaluateAll(nodes => nodes.map(n => [n.href, n.rel])), [['https://example.org/checkout', 'noopener noreferrer']])
  assert.match(await body.locator('pre').textContent(), /~~~not-a-fence/)
  for (const width of [930, 640, 420]) {
    await page.setViewportSize({ width, height: 880 })
    await checkWidths()
  }
  await body.locator('.cete_code_head button[aria-pressed]').click()
  assert.ok(await body.locator('.cete_code_pre').evaluate(n => n.scrollWidth > n.clientWidth))
  await checkWidths()
  await page.setViewportSize(desktop)
  await page.evaluate(() => localStorage.setItem('cete.locale', 'en'))
  await page.reload()
  await select(bots.find(bot => bot.name === 'Lumi'))
  await body.getByRole('button', { name: 'Wrap lines' }).waitFor()
  await body.getByText('Checkout experiment').waitFor()
  assert.equal(await body.locator('math').count(), 1)
  await body.getByText('$$example$$', { exact: true }).waitFor()
  await checkWidths()
  await capture('rich-reply-en')
  await select(moby)
  await body.getByText('结账体验对比').waitFor()
  // Keep the stream open across the closing fence. Before it arrives, no partial formula should be parsed.
  await page.evaluate(() => {
    const original = window.fetch
    window.fetch = (url, options) => {
      if (url !== '/api/cete/send') return original(url, options)
      const stream = new ReadableStream({
        start(controller) {
          window.emitReply = event => controller.enqueue(new TextEncoder().encode('data: ' + JSON.stringify(event) + '\n\n'))
          window.finishReply = () => { controller.close(); window.fetch = original }
        },
      })
      return Promise.resolve(new Response(stream, { headers: { 'Content-Type': 'text/event-stream' } }))
    }
  })
  let active
  await page.route('**/api/cete/outbox?*', route => {
    if (route.request().method() === 'POST') active = { id: route.request().postDataJSON().id, local: true }
    return route.fulfill({ json: { revision: 2, queued: [], active } })
  })
  const input = shell.locator('.cete_composer_input')
  await input.fill('Show the formula')
  await input.press('Enter')
  await page.waitForFunction(() => !!window.emitReply)
  await page.evaluate(bot => {
    window.emitReply({ type: 'bot-start', botId: bot.id, botName: bot.name, mode: 'agent' })
    window.emitReply({ type: 'text-delta', botId: bot.id, delta: 'Formula\n~~~math\nx^2 + 1' })
  }, moby)
  const stream = shell.locator('.cete_streaming')
  await stream.locator('pre').waitFor()
  await page.evaluate(botId => window.emitReply({ type: 'text-delta', botId, delta: '\n~~~\n' }), moby.id)
  await stream.locator('math').waitFor()
  assert.equal(await stream.locator('pre').count(), 0)
  await page.evaluate(() => window.finishReply())
  assert.deepEqual(errors, [])
  console.log('Rich replies and room task rendering passed')
} finally {
  await close()
}
