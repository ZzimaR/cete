// Run against a disposable DSH Web profile with the candidate installed.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const url = process.env.CETE_WEB_URL
assert.ok(url, 'Set CETE_WEB_URL to a disposable DSH Web profile with Cete installed.')

function gate() {
  let release
  const promise = new Promise(resolve => { release = resolve })
  return { promise, release }
}
const browser = await chromium.launch({
  ...(process.env.CETE_BROWSER_CHANNEL ? { channel: process.env.CETE_BROWSER_CHANNEL } : {}),
})
try {
  const page = await browser.newPage({ viewport: { width: 1360, height: 850 } })
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(url)
  await page.getByRole('button', { name: /^(Continue|继续)$/ }).first().click({ timeout: 2500 }).catch(() => {})
  const shell = page.locator('.cete_shell')
  const bots = await page.evaluate(async () => (await (await fetch('/api/cete/bots')).json()).bots)
  const dm = bots.find(bot => bot.name === 'Moby')
  const room = bots.find(bot => bot.name === '鲸群议会')
  assert.ok(dm && room, 'The profile must have its seeded bot and room.')

  const uploads = gate()
  const uploadStarted = gate()
  const history = gate()
  const historyStarted = gate()
  const calls = []
  await page.route('**/api/cete/attachment-upload', async route => {
    uploadStarted.release()
    await uploads.promise
    await route.continue()
  })
  let syncStage = 'original'
  await page.route('**/api/cete/messages?*', async route => {
    const query = new URL(route.request().url()).searchParams
    if (query.get('botId') === room.id) {
      historyStarted.release()
      await history.promise
      await route.fulfill({ status: 503, json: { error: 'history temporarily unavailable' } })
    } else if (query.get('botId') === dm.id) {
      if (syncStage === 'new') {
        assert.equal(query.get('cursorId'), 'current-msg')
        return route.fulfill({ json: { ok: true, hasMore: false, messages: [
          { id: 'background', seq: 102, role: 'user', text: 'background reply', timestampMs: 2 },
        ] } })
      }
      if (syncStage === 'clear') {
        assert.equal(query.get('cursorId'), 'background')
        return route.fulfill({ json: { ok: true, reset: true, hasMore: false, messages: [] } })
      }
      const before = query.get('beforeSeq')
      await route.fulfill({
        json: {
          ok: true,
          hasMore: !before,
          messages: [{ id: before ? 'older-msg' : 'current-msg', seq: before ? 1 : 101, role: 'user',
            text: before ? 'older history entry' : 'private history entry', timestampMs: 1 }],
        },
      })
    } else {
      await route.continue()
    }
  })
  await page.route('**/api/cete/outbox?*', async route => {
    if (route.request().method() === 'GET') return route.continue()
    calls.push({ ...route.request().postDataJSON(), botId: new URL(route.request().url()).searchParams.get('botId') })
    await route.fulfill({ status: 409, json: { error: 'send rejected by test' } })
  })
  // The new-profile host welcome sheet can remain open over the workbench.
  const hostMask = page.locator('[role=presentation] > [aria-hidden=true]').first()
  // The preview notice and sign-in sheet can appear back to back with identical masks.
  await page.addLocatorHandler(hostMask, async () => {
    const proceed = page.getByRole('button', { name: /^(Continue|继续)$/ }).first()
    if (await proceed.isVisible()) await proceed.click({ timeout: 600 }).catch(() => {})
    else await hostMask.click({ position: { x: 4, y: 4 } })
  }, { noWaitAfter: true })
  await page.getByRole('button', { name: 'Cete', exact: true }).first().click()


  const select = name => shell.locator('.cete_item').filter({ has: page.getByText(name, { exact: true }) }).click()
  const input = shell.locator('.cete_composer_input')
  await select(dm.name)
  await shell.getByText('private history entry', { exact: true }).waitFor()
  await shell.getByRole('button', { name: '加载更早的消息' }).click()
  await shell.getByText('older history entry', { exact: true }).waitFor()
  await input.fill('draft for Moby')
  const uploaded = page.waitForResponse(response => response.url().endsWith('/attachment-upload'))
  await shell.locator('input[type=file]').setInputFiles({
    name: 'private.txt', mimeType: 'text/plain', buffer: Buffer.from('sample attachment'),
  })
  await uploadStarted.promise
  assert.equal(await shell.getByTitle('发送', { exact: true }).isDisabled(), true)
  await input.press('Enter')
  await select(room.name)
  await historyStarted.promise
  assert.equal(await input.inputValue(), '')
  await shell.getByText('正在加载对话…', { exact: true }).waitFor()
  assert.equal(await shell.getByText('private history entry', { exact: true }).count(), 0)
  await input.fill('team draft')
  uploads.release()
  assert.ok((await uploaded).ok())
  assert.equal(await shell.getByText('private.txt', { exact: true }).count(), 0)

  await select(dm.name)
  await shell.getByText('private.txt', { exact: true }).waitFor()
  assert.equal(await input.inputValue(), 'draft for Moby')
  history.release()
  await select(room.name)
  await shell.getByText('history temporarily unavailable', { exact: true }).waitFor()
  assert.equal(await input.inputValue(), 'team draft')
  assert.equal(await shell.getByText('private history entry', { exact: true }).count(), 0)
  assert.equal(calls.length, 0, 'Enter must be blocked while the attachment uploads.')

  const rejection = page.waitForResponse(response => response.url().includes('/api/cete/outbox?') && response.request().method() === 'POST')
  await select(dm.name)
  await input.press('Enter')
  await rejection
  await shell.getByText(/send rejected by test/).waitFor()
  assert.equal(calls.length, 1)
  assert.equal(calls[0].botId, dm.id)
  assert.equal(calls[0].attachmentIds.length, 1)
  assert.equal(await input.inputValue(), 'draft for Moby')
  await shell.getByText('private.txt', { exact: true }).waitFor()
  syncStage = 'new'
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await shell.getByText('background reply', { exact: true }).waitFor()
  await shell.getByText('older history entry', { exact: true }).waitFor()
  syncStage = 'clear'
  await shell.getByTitle('刷新', { exact: true }).click()
  await shell.getByText('background reply', { exact: true }).waitFor({ state: 'detached' })
  assert.equal(await shell.getByText('older history entry', { exact: true }).count(), 0)
  assert.equal(await input.inputValue(), 'draft for Moby')
  await select(room.name)
  await page.setViewportSize({ width: 390, height: 844 })
  const title = shell.locator('.cete_header_title')
  assert.equal(await title.innerText(), room.name)
  assert.ok(await title.evaluate(el => el.scrollWidth <= el.clientWidth), 'Mobile room title should fit.')
  const mode = shell.getByTitle('切换团队协作模式')
  assert.equal(await mode.isVisible(), true)
  assert.ok(await mode.evaluate(el => el.getBoundingClientRect().bottom <= document.querySelector('.cete_header').getBoundingClientRect().bottom))
  await page.unroute('**/api/cete/messages?*')
  // Exercise the real task controls with deterministic responses, without a model call.
  await page.setViewportSize({ width: 1360, height: 850 })
  await select(dm.name)
  const queueRequests = []
  await page.unroute('**/api/cete/outbox?*')
  let snapshot = { revision: 1, queued: [] }
  await page.route('**/api/cete/outbox?*', async route => {
    const req = route.request()
    if (new URL(req.url()).searchParams.get('botId') !== dm.id) return route.continue()
    if (req.method() === 'POST') {
      const body = req.postDataJSON()
      queueRequests.push(body)
      if (queueRequests.length === 1) {
        snapshot.active = { id: body.id, local: false }
      } else if (queueRequests.length === 2) {
        return route.fulfill({ status: 409, json: { error: 'queued send rejected by test' } })
      } else if (body.action === 'submit') {
        snapshot.queued.push({ ...body, fileNames: [] })
      } else if (body.action === 'remove') {
        snapshot.queued = snapshot.queued.filter(item => item.id !== body.id)
      }
    }
    await route.fulfill({ json: snapshot })
  })
  await input.fill('First message for queue')
  await input.press('Enter')
  await shell.getByTitle('停止', { exact: true }).waitFor()
  await input.fill('Queued message to retry')
  await input.press('Enter')
  await shell.getByText(/queued send rejected by test/).waitFor()
  assert.equal(await input.inputValue(), 'Queued message to retry')
  await input.press('Enter')
  const queued = shell.locator('.cete_queue_item').filter({ hasText: 'Queued message to retry' })
  await queued.waitFor()
  assert.deepEqual(queueRequests[2], queueRequests[1])
  await select(room.name)
  await select(dm.name)
  await queued.waitFor()
  await queued.getByRole('button', { name: '删除排队消息' }).click()
  await queued.waitFor({ state: 'detached' })

  const actions = []
  const task = { id: 'task-browser', ownerName: 'Moby', ownerId: dm.id, conversationId: room.id,
    mode: 'async', status: 'running', objective: 'Check the login flow' }
  await page.route('**/api/cete/tasks*', async route => {
    const request = route.request()
    if (request.method() === 'POST') {
      const { action, taskId, message } = request.postDataJSON()
      actions.push([action, taskId, message])
      if (action === 'pause') task.status = 'paused'
      if (action === 'resume') task.status = 'running'
      if (action === 'cancel') task.status = 'cancelled'
      await route.fulfill({ json: { ok: true, task, delivered: 'queued' } })
      return
    }
    const visible = new URL(request.url()).searchParams.get('conversationId') === room.id && task.status !== 'cancelled'
    await route.fulfill({ json: { ok: true, tasks: visible ? [task] : [], activeCount: Number(visible) } })
  })
  await select(dm.name)
  await shell.locator('.cete_header_title').filter({ hasText: dm.name }).waitFor()
  await select(room.name)
  const panel = shell.getByRole('button', { name: '群聊面板', exact: true })
  await panel.click()
  const path = shell.locator('.cete_proj_drawer_path')
  await path.waitFor()
  assert.equal(await path.evaluate(el => getComputedStyle(el).borderRadius), '8px')
  assert.equal(await shell.locator('.cete_member_stack_btn').count(), 0)
  assert.ok(await shell.locator('.cete_proj_member_list button').count() > 0)
  await panel.click()
  const bar = shell.locator('.cete_bg_tasks_bar')
  const control = name => bar.getByRole('button', { name, exact: true })
  await bar.waitFor()
  assert.equal(await bar.locator('.cete_bg_task_chip').count(), 0)
  assert.equal((await bar.boundingBox()).width, (await shell.locator('.cete_composer').boundingBox()).width)
  await bar.locator('.cete_bg_tasks_title').click()
  await control('暂停').click()
  await control('恢复').click()
  await control('暂停').waitFor()
  await control('插话').click()
  await bar.locator('input').fill('check both accounts')
  await control('发送插话').click()
  await bar.locator('input').waitFor({ state: 'detached' })
  await control('插话').click()
  await bar.locator('input').fill('room-only draft')
  await select(dm.name)
  await bar.waitFor({ state: 'detached' })
  await select(room.name)
  await bar.locator('.cete_bg_tasks_title').click()
  await control('插话').click()
  assert.equal(await bar.locator('input').inputValue(), '')
  await bar.locator('.cete_bg_task_cancel').click()
  await bar.waitFor({ state: 'detached' })
  assert.deepEqual(actions, [
    ['pause', task.id, undefined], ['resume', task.id, undefined],
    ['steer', task.id, 'check both accounts'], ['cancel', task.id, undefined],
  ])
  assert.deepEqual(errors, [])
  console.log('DSH Web browser regressions passed')
} finally {
  await browser.close()
}
