// The starter guide, a reviewed delivery draft, mentions and file links in replies, and a narrow window.
import assert from 'node:assert/strict'
import { addCouncil, openApp } from './app.mjs'
import { openUtility } from './navigation.mjs'

async function checkMentions(page, room, bots) {
  const shell = page.locator('.cete_shell')
  const [worker, reviewer] = room.memberIds.map(id => bots.find(bot => bot.id === id))
  const files = ['index.d.ts', 'readme.md', 'integration.test.js', 'priority.test.js'].map(name => ({ name, size: 32, kind: 'file' }))
  await page.route('**/api/cete/workspace-files?*', route => route.fulfill({ json: { files } }))
  const code = 'export interface Limit {\n  size: number\n}\n'
  const doc = '# Queue\n\n**Tasks**\n\n<script>void 0</script>'
  await page.route('**/api/cete/workspace-preview?*', route => route.fulfill({
    json: { text: ({ 'readme.md': doc, 'dir/readme.md': '# Nested document' })[new URL(route.request().url()).searchParams.get('file')] ?? code },
  }))
  const extra = ['Types', '工程鱼'].map((name, i) => ({ ...worker, name, id: 'bot-example' + i }))
  const messages = [
    { id: 'user', seq: 0, role: 'user', timestampMs: 1, text: '@工程鱼 请检查 Types，保留 `@Types` 和 mail@Types.com' },
    { id: 'review', seq: 1, role: 'bot', timestampMs: 2, senderId: worker.id, senderName: worker.name,
      replyToBotId: reviewer.id, replyToBotName: reviewer.name, status: 'done',
      text: 'index.d.ts、readme.md 已更新。integration.test.js新增 3/3、[priority.test.js](./priority.test.js) 通过。\n' +
        '`index.d.ts` · `node priority.test.js` · other.readme.md · dir/readme.md · missing.md\n\n' +
        '**Types and docs**\n\ntypes.ts · 工程鱼 · `Types` · `@Types` · mail@Types.com · [Types](types.ts)\n\n' +
        '**@types**，请 @工程鱼 复核 `' + reviewer.id + '`。\n\n```ts\n@Types\n```' },
  ]
  await page.route('**/api/cete/bots', route => route.fulfill({ json: { bots: [...bots, ...extra] } }))
  await page.route('**/api/cete/messages?*', route => route.fulfill({ json: { messages, hasMore: false } }))
  await page.reload()
  await shell.locator('.cete_item').filter({ hasText: room.name }).click()
  const reply = shell.locator('[data-cete-message="review"]')
  const body = reply.locator('.cete_turn_body')
  await body.locator('strong').first().waitFor()
  await body.locator('.cete_md_ref').first().waitFor()
  assert.deepEqual(await body.locator('.cete_md_ref').allTextContents(), [...files.map(f => f.name), 'index.d.ts', 'dir/readme.md'])
  await body.locator('.cete_md_ref').first().click()
  const preview = shell.locator('.cete_file_preview')
  assert.equal(await preview.locator('pre').textContent(), code)
  assert.equal(await preview.locator('.cete_source_line').count(), 4)
  assert.ok(await preview.locator('.hljs-keyword').count() > 0)
  await preview.getByRole('button', { name: '自动换行' }).click()
  assert.equal(await preview.locator('pre').getAttribute('data-wrap'), 'false')
  await preview.getByRole('button', { name: /^关闭标签页/ }).click()
  await body.locator('.cete_md_ref').nth(1).click()
  await preview.getByRole('heading', { name: 'Queue' }).waitFor()
  assert.equal(await preview.locator('script').count(), 0)
  await preview.getByRole('button', { name: '源码' }).click()
  assert.equal(await preview.locator('pre').textContent(), doc)
  await preview.getByRole('button', { name: /^关闭标签页/ }).click()
  await body.locator('.cete_md_ref').last().click()
  await preview.getByRole('heading', { name: 'Nested document' }).waitFor()
  await preview.getByRole('button', { name: /^关闭标签页/ }).click()
  await page.unroute('**/api/cete/workspace-files?*')
  await page.unroute('**/api/cete/workspace-preview?*')
  assert.equal(await body.locator('strong').first().innerText(), 'Types and docs')
  assert.deepEqual(await body.locator('.cete_md_bot_name').allTextContents(), ['Types', '工程鱼', reviewer.name])
  assert.equal(await body.locator('.cete_md_bot_avatar').count(), 3)
  assert.ok(await reply.locator('.cete_handoff_pill .cete_md_bot_chip').evaluate(chip => {
    const box = chip.getBoundingClientRect()
    const parent = chip.parentElement.getBoundingClientRect()
    return parent.top <= box.top && parent.bottom >= box.bottom
  }))
  assert.equal(await reply.locator('.cete_handoff_pill .cete_md_bot_name').innerText(), reviewer.name)
  assert.deepEqual(await shell.locator('.cete_user_text .cete_md_bot_name').allTextContents(), ['工程鱼'])
  await body.locator('.cete_md_bot_chip_btn').first().click()
  await shell.locator('.cete_header_title').getByText('Types', { exact: true }).waitFor()
}

const { page, connect, close } = await openApp({ width: 1280 })
try {
  await connect()
  await addCouncil(page)
  const bots = await page.evaluate(async () => (await (await fetch('/api/cete/bots')).json()).bots)
  const room = bots.find(bot => bot.name === '鲸群议会')
  const shell = page.locator('.cete_shell')
  const input = shell.locator('.cete_composer_input')
  const sends = []
  page.on('request', req => {
    if (req.method() === 'POST' && /api\/cete\/(outbox|ask|runs)/.test(req.url())) sends.push(req.url())
  })
  await shell.locator('.cete_item').filter({ hasText: room.name }).click()
  await shell.locator('.cete_try').waitFor()
  const worker = bots.find(bot => room.memberIds[0] === bot.id)
  const draft = '@' + worker.name + ' 帮我改进登录页的错误提示，保留原有逻辑。'
  await input.fill(draft)
  await shell.getByRole('button', { name: /加入验收/ }).click()
  const withReviewer = await input.inputValue()
  assert.ok(withReviewer.startsWith('@' + worker.name + ' @'))
  await shell.getByText('如何验收', { exact: true }).click()
  await shell.getByText('复核人只检查结果，不能修改文件或执行命令。', { exact: true }).waitFor()
  await shell.getByText('如何验收', { exact: true }).click()
  await openUtility(shell, '使用指南')
  assert.equal(await shell.locator('.cete_starter:disabled').count(), 4)
  await shell.locator('.cete_item').filter({ hasText: worker.name }).first().click()
  await shell.locator('.cete_try_rows button').first().click()
  assert.ok(await input.inputValue())
  // The list steps aside while there is a draft to protect.
  await shell.locator('.cete_try').waitFor({ state: 'hidden' })
  assert.equal(await shell.locator('.cete_dispatch_tag').count(), 0)
  await shell.locator('.cete_item').filter({ hasText: room.name }).click()
  assert.equal(await input.inputValue(), withReviewer)
  await shell.getByTitle('取消本次安排').click()
  assert.equal(await input.inputValue(), draft)
  await input.fill('')
  await openUtility(shell, '使用指南')
  await shell.getByText('关联本地项目', { exact: true }).click()
  const editor = shell.locator('.cete_editor_modal')
  await editor.locator('.cete_room_folders[open]').getByText('共享工作目录', { exact: true }).waitFor()
  await editor.getByRole('button', { name: '关闭', exact: true }).click()
  await openUtility(shell, '使用指南')
  await shell.locator('.cete_guide [data-mode=review]').click()
  await shell.locator('.cete_dispatch_tag').first().waitFor()
  assert.equal(await shell.locator('.cete_check_help[open]').count(), 0)
  assert.equal((await input.inputValue()).split('@').length, 3)
  await page.setViewportSize({ width: 360, height: 800 })
  await page.waitForFunction(() => {
    const box = document.querySelector('.cete_composer')
    const text = box.querySelector('textarea')
    return box.clientWidth < 360 && box.scrollWidth <= box.clientWidth &&
      text.scrollHeight <= text.clientHeight + 1 && text.clientHeight < 150
  })
  assert.deepEqual(sends, [])
  await page.setViewportSize({ width: 1280, height: 850 })
  await checkMentions(page, room, bots)

  await page.evaluate(() => localStorage.setItem('cete.locale', 'en'))
  await page.reload()
  // Let the restored conversation mount before opening a menu that closes on blur.
  await input.waitFor()
  await shell.locator('.cete_dock_btn').click()
  await shell.getByRole('button', { name: 'Team templates', exact: true }).click()
  await shell.getByRole('button', { name: 'Start a blank room' }).click()
  await editor.getByRole('button', { name: 'Create room', exact: true }).waitFor()
  await editor.getByRole('tab', { name: /Members and collaboration/ }).click()
  const limit = editor.getByRole('spinbutton', { name: /Max turns/ })
  assert.equal(await limit.isVisible(), false)
  await editor.getByText('Advanced', { exact: true }).click()
  await limit.waitFor()
  assert.equal(await editor.getByText('Collaboration mode', { exact: true }).count(), 0)
  await page.setViewportSize({ width: 360, height: 800 })
  await page.waitForFunction(() => {
    const panel = document.querySelector('#cete-editor')
    return panel && panel.clientWidth <= 360 && panel.scrollWidth <= panel.clientWidth + 1
  })
} finally {
  await close()
}
