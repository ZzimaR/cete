// Conversations, the queue, task controls, settings and the inbox, with fixed API answers.
import assert from 'node:assert/strict'
import { formatNotice } from '@cete/contracts/notice.ts'
import { addCouncil, openApp } from './app.mjs'
import { openSection, openSettings, openUtility } from './navigation.mjs'
import { checkSidebarLayouts } from './sidebar.mjs'

function gate() {
  let release
  const promise = new Promise(resolve => { release = resolve })
  return { promise, release }
}

const { page, connect, close } = await openApp()
try {
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await connect()
  await addCouncil(page)
  const shell = page.locator('.cete_shell')
  const bots = await page.evaluate(async () => (await (await fetch('/api/cete/bots')).json()).bots)
  const dm = bots.find(bot => bot.name === 'Moby')
  const room = bots.find(bot => bot.name === '鲸群议会')
  assert.ok(dm && room, 'Council fixture must include Moby and a room.')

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
  const roomSuggestions = gate()
  const roomRequested = gate()
  await page.route('**/api/cete/memories?*', async route => {
    const query = new URL(route.request().url()).searchParams
    const id = query.get('sourceConversationId')
    if (query.get('status') !== 'pending' || (id !== dm.id && id !== room.id)) return route.continue()
    if (id === room.id) {
      roomRequested.release()
      await roomSuggestions.promise
    }
    await route.fulfill({ json: { ok: true, memories: [{
      id: 'suggestion-' + id, sourceConversationId: id, scope: 'user',
      content: id === dm.id ? 'private suggestion' : 'team suggestion',
    }] } })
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
  await page.reload()

  // A truncated breakdown must still use the full period's token count.
  await page.route('**/api/cete/usage?*', async route => {
    const response = await route.fetch()
    const data = await response.json()
    data.totals.input = 100
    data.groups.model = [{ ...data.totals, label: 'demo', input: 25 }]
    await route.fulfill({ json: data })
  }, { times: 1 })
  await openUtility(shell, '用量与预算')
  const usage = shell.locator('.cete_usage')
  await usage.getByText('预估费用', { exact: true }).first().waitFor()
  assert.equal(await usage.locator('.cete_usage_share').innerText(), '25%')
  await usage.getByRole('tab', { name: /^预算/ }).click()
  await usage.locator('[name=limit]').fill('3.25')
  await usage.getByText('保存预算').click()
  await usage.locator('.cete_usage_limit').filter({ hasText: '$3.25' }).waitFor()
  await usage.locator('[name=limit]').fill('0')
  await usage.getByText('保存预算').click()
  await usage.locator('.cete_usage_limit').waitFor({ state: 'detached' })
  await usage.getByRole('tab', { name: '价格', exact: true }).click()
  await usage.getByLabel('模型标识').fill('custom/browser-fixture')
  for (const field of ['input', 'output', 'cached']) await usage.locator('[name=' + field + ']').fill('0.1')
  await usage.getByText('保存价格').click()
  await usage.getByText('移除自定义价格').click()
  await usage.getByText('移除自定义价格').waitFor({ state: 'detached' })
  await page.setViewportSize({ width: 360, height: 800 })
  await page.waitForFunction(() => {
    const body = document.querySelector('.cete_set_scroll')
    return body && body.scrollWidth <= body.clientWidth + 1
  })
  await page.setViewportSize({ width: 1360, height: 850 })
  await page.keyboard.press('Escape')
  await usage.waitFor({ state: 'detached' })

  const select = name => shell.locator('.cete_item').filter({ has: page.getByText(name, { exact: true }) }).click()
  const input = shell.locator('.cete_composer_input')
  await select(dm.name)
  await shell.getByText('private history entry', { exact: true }).waitFor()
  await shell.getByRole('button', { name: '加载更早的消息' }).click()
  await shell.getByText('older history entry', { exact: true }).waitFor()
  await shell.getByText('private suggestion', { exact: true }).waitFor()
  await input.fill('draft for Moby')
  const uploaded = page.waitForResponse(response => response.url().endsWith('/attachment-upload'))
  await shell.locator('.cete_composer input[type=file]').setInputFiles({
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
  // A delayed room response must not replace suggestions for the reopened DM.
  await roomRequested.promise
  await shell.getByText('private suggestion', { exact: true }).waitFor()
  const received = page.waitForResponse(response => response.url().includes('/api/cete/memories?')
    && new URL(response.url()).searchParams.get('sourceConversationId') === room.id)
  roomSuggestions.release()
  await (await received).finished()
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  assert.equal(await shell.getByText('team suggestion', { exact: true }).count(), 0)
  assert.equal(await shell.getByText('private suggestion', { exact: true }).count(), 1)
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
  // Returning to the window refreshes at most once every three seconds.
  await page.waitForTimeout(3100)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await shell.getByText('background reply', { exact: true }).waitFor({ state: 'detached' })
  assert.equal(await shell.getByText('older history entry', { exact: true }).count(), 0)
  assert.equal(await input.inputValue(), 'draft for Moby')
  await select(room.name)
  await page.setViewportSize({ width: 390, height: 844 })
  const title = shell.locator('.cete_header_title')
  assert.equal(await title.innerText(), room.name)
  // The host and workbench resize on different frames after the breakpoint changes.
  await page.waitForFunction(() => {
    const el = document.querySelector('.cete_shell .cete_header_title')
    return el && el.clientWidth > 0 && el.scrollWidth <= el.clientWidth
  }, undefined, { timeout: 2500 })
  assert.equal(await shell.getByTitle('切换协作模式').count(), 0)
  await page.unroute('**/api/cete/messages?*')
  // Exercise the real task controls with deterministic responses, without a model call.
  await page.setViewportSize({ width: 1360, height: 850 })
  await select(dm.name)
  // Hold a local stream open. A remote active snapshot alone does not exercise upload guards.
  await page.evaluate(() => {
    const original = window.fetch
    window.fetch = (url, options) => {
      if (url !== '/api/cete/send') return original(url, options)
      const stream = new ReadableStream({
        start(controller) {
          window.emitCete = event => controller.enqueue(new TextEncoder().encode('data: ' + JSON.stringify(event) + '\n\n'))
          window.endCete = () => { controller.close(); window.fetch = original }
        },
      })
      return Promise.resolve(new Response(stream, { headers: { 'Content-Type': 'text/event-stream' } }))
    }
  })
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
        snapshot.active = { id: body.id, local: true }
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
  assert.equal(await shell.getByTitle('停止', { exact: true }).count(), 1)
  await shell.getByRole('button', { name: '停止本轮', exact: true }).waitFor()
  assert.equal(await shell.locator('.cete_relay_ribbon').count(), 0)
  await page.waitForFunction(() => Boolean(window.emitCete))
  await page.evaluate(dm => {
    window.emitCete({ type: 'bot-start', botId: dm.id, botName: dm.name, mode: 'agent' })
    window.emitCete({ type: 'reasoning-delta', botId: dm.id, delta: 'first thought' })
  }, dm)
  const thinking = shell.locator('.cete_think[data-live="true"]')
  const expandThought = async () => {
    const line = shell.locator('.cete_process[data-live]')
    await thinking.waitFor({ state: 'attached' })
    assert.equal(await line.evaluate(el => el.open), false)
    await line.locator(':scope > summary').click()
    await thinking.waitFor()
  }
  await expandThought()
  await page.evaluate(botId => window.emitCete({ type: 'text-delta', botId, delta: 'intermediate output' }), dm.id)
  await thinking.waitFor({ state: 'detached' })
  await page.evaluate(botId => window.emitCete({ type: 'reasoning-delta', botId, delta: 'second thought' }), dm.id)
  await shell.locator('.cete_process[open]:not([data-live]) .cete_think_body').getByText('first thought', { exact: true }).waitFor()
  await shell.locator('.cete_process[data-live] > summary').getByText('second thought', { exact: true }).waitFor()
  await expandThought()
  // Remount the chat as Windows Desktop, where native wheel scrolling can
  // return to an old offset after jumping to the end of a long thread.
  await page.evaluate(() => Object.defineProperty(navigator, 'userAgent', {
    configurable: true, value: 'Mozilla/5.0 (Windows NT 10.0) Chrome/140 Electron/38',
  }))
  await openUtility(shell, '记忆')
  await shell.locator('.cete_scroll').waitFor({ state: 'detached' })
  await select(dm.name)
  await thinking.waitFor({ state: 'attached' })
  await page.evaluate(botId => {
    delete navigator.userAgent
    window.emitCete({ type: 'text-delta', botId, delta: '\n\nLong reply paragraph.\n\n'.repeat(140) })
  }, dm.id)
  const scroll = shell.locator('.cete_scroll')
  const jump = shell.locator('.cete_jump')
  const gap = () => scroll.evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop)
  await page.waitForFunction(() => document.querySelector('.cete_scroll').scrollTop > 2000)
  // The reasoning collapse changes scrollHeight even when the wheel delta is exact.
  await scroll.evaluate(el => Promise.allSettled(el.getAnimations({ subtree: true })
    .filter(animation => animation.transitionProperty === 'grid-template-rows')
    .map(animation => animation.finished)))
  await scroll.hover()
  await page.mouse.wheel(0, -1800)
  await jump.waitFor()
  await jump.click()
  await jump.waitFor({ state: 'detached' })
  await scroll.hover()
  await page.mouse.wheel(0, -120)
  await jump.waitFor()
  assert.ok(Math.abs(await gap() - 120) <= 2)
  const before = await scroll.evaluate(el => el.scrollTop)
  await page.evaluate(botId => window.emitCete({ type: 'text-delta', botId, delta: '\n\nMore content' }), dm.id)
  await shell.getByText('More content', { exact: true }).waitFor()
  assert.equal(await scroll.evaluate(el => el.scrollTop), before)
  // A synthetic wheel has no browser default. Only the desktop handler moves it.
  assert.equal(await scroll.evaluate(el => el.dispatchEvent(new WheelEvent('wheel', {
    deltaY: 80, bubbles: true, cancelable: true,
  }))), false)
  assert.equal(await scroll.evaluate(el => el.scrollTop), before + 80)
  await jump.click()
  // Folding the sidebar rewraps the conversation. The newest text stays in view.
  for (const name of ['收起侧栏', '展开侧栏']) {
    await shell.getByRole('button', { name, exact: true }).first().click()
    await page.waitForTimeout(400)
    assert.ok(await gap() <= 2, name + ' keeps the end of the conversation in view')
  }
  await page.evaluate(botId => window.emitCete({ type: 'reasoning-delta', botId, delta: 'thinking\n'.repeat(50) }), dm.id)
  await expandThought()
  const body = thinking.locator('.cete_think_body')
  await body.waitFor()
  assert.equal(await body.evaluate(el => {
    el.scrollTop = 100
    return el.dispatchEvent(new WheelEvent('wheel', { deltaY: -60, bubbles: true, cancelable: true }))
  }), true)
  const paste = () => input.evaluate(async element => {
    const data = new DataTransfer()
    const blob = await new Promise(resolve => document.createElement('canvas').toBlob(resolve))
    data.items.add(new File([blob], 'screenshot.png', { type: 'image/png' }))
    element.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }))
  })
  const thumb = shell.locator('.cete_att_thumb[title="screenshot.png"]')
  await paste()
  await thumb.locator('.cete_att_thumb_remove').click()
  await thumb.waitFor({ state: 'detached' })
  await paste()
  await thumb.waitFor()
  await input.fill('Queued message to retry')
  await shell.getByRole('button', { name: '排队发送', exact: true }).waitFor()
  assert.equal(await shell.getByTitle('停止', { exact: true }).count(), 1)
  await input.press('Enter')
  await shell.getByText(/queued send rejected by test/).waitFor()
  assert.equal(await input.inputValue(), 'Queued message to retry')
  await input.press('Enter')
  const queued = shell.locator('.cete_queue_item').filter({ hasText: 'Queued message to retry' })
  await queued.waitFor()
  assert.deepEqual(queueRequests[2], queueRequests[1])
  assert.equal(queueRequests[2].attachmentIds.length, 1)
  delete snapshot.active
  await page.evaluate(() => window.endCete())
  await select(room.name)
  await select(dm.name)
  await queued.waitFor()
  await queued.getByRole('button', { name: '删除排队消息' }).click()
  await queued.waitFor({ state: 'detached' })

  const roomRequests = []
  const busyRoom = async route => {
    const req = route.request()
    if (new URL(req.url()).searchParams.get('botId') !== room.id) return route.fallback()
    if (req.method() === 'POST') roomRequests.push(req.postDataJSON())
    await route.fulfill({ json: { revision: 2, active: { id: 'busy-room', local: false }, queued: [] } })
  }
  await page.route('**/api/cete/outbox?*', busyRoom)
  await select(room.name)
  const member = bots.find(bot => room.memberIds[0] === bot.id)
  await input.fill('@' + member.name + ' check independently')
  await shell.getByRole('button', { name: '排队发送', exact: true }).waitFor()
  // An active room keeps its draft while access changes are saved.
  await shell.locator('.cete_project_access:not(.cete_folder_switch)').click()
  const override = shell.locator('.cete_member_perm_select').first()
  await override.selectOption('read-only')
  await shell.locator('.cete_room_perm_row .cete_chip').first().waitFor()
  assert.equal(await override.inputValue(), 'read-only')
  await override.selectOption('auto')
  await shell.locator('.cete_room_perm_row .cete_chip').first().waitFor({ state: 'hidden' })
  await page.keyboard.press('Escape')
  await shell.locator('.cete_folder_switch').click()
  await shell.getByRole('button', { name: '会话文件夹', exact: true }).click()
  await shell.locator('.cete_project_choices .cete_folders_box').waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await input.inputValue(), '@' + member.name + ' check independently')
  await shell.getByRole('button', { name: '并行派发', exact: true }).click()
  await page.waitForFunction(() => !document.querySelector('.cete_composer_input').value)
  assert.equal(roomRequests[0].dispatchMode, 'parallel')
  const reviewer = bots.find(bot => room.memberIds[1] === bot.id)
  await shell.getByRole('button', { name: '消息工具' }).click()
  await shell.getByText('交付验收', { exact: true }).click()
  await shell.getByRole('button', { name: '试填一个例子' }).click()
  assert.match(await input.inputValue(), /写一份周报/)
  assert.equal((await input.inputValue()).split('\n验收项：').length, 3)
  await shell.getByRole('button', { name: '添加验收项' }).click()
  assert.match(await input.inputValue(), /\n验收项：$/)
  assert.equal(roomRequests.length, 1)
  await input.fill('@' + member.name + ' @' + reviewer.name + ' review this memo')
  const roles = shell.locator('.cete_review_roles .cete_md_bot_name')
  assert.deepEqual(await roles.allTextContents(), [member.name, reviewer.name])
  assert.equal(await shell.locator('.cete_review_roles .cete_md_bot_chip_btn').count(), 2)
  await shell.getByTitle('点击切换自动返工上限（0–3 次）').click()
  await input.press('Enter')
  await page.waitForFunction(() => !document.querySelector('.cete_composer_input').value)
  assert.equal(roomRequests[1].dispatchMode, 'review')
  assert.equal(roomRequests[1].reviewReworks, 2)
  assert.equal(await shell.locator('.cete_review_roles').count(), 0)
  const requestReview = '@' + member.name + ' 修复登录，做完让 @' + reviewer.name + ' 验收，最多返工两次。'
  await input.fill(requestReview)
  const suggestion = shell.getByRole('button', { name: /改用交付验收/ })
  await suggestion.waitFor()
  assert.equal(await shell.locator('.cete_review_roles button button').count(), 0)
  await suggestion.click()
  assert.equal(await input.inputValue(), '@' + member.name + ' @' + reviewer.name + ' 修复登录')
  await shell.getByTitle('取消本次安排').click()
  assert.equal(await input.inputValue(), requestReview)
  await suggestion.click()
  await input.press('Enter')
  await page.waitForFunction(() => !document.querySelector('.cete_composer_input').value)
  assert.equal(roomRequests[2].reviewReworks, 2)
  assert.equal(roomRequests[2].dispatchMode, 'review')
  await page.unroute('**/api/cete/outbox?*', busyRoom)
  await select(dm.name)

  const actions = []
  let waiting
  let taskReads = 0
  const task = { id: 'task-browser', ownerName: 'Moby', ownerId: dm.id, conversationId: room.id,
    mode: 'async', status: 'running', objective: 'Check the login flow', requesterId: 'user',
    createdAtMs: Date.now(), updatedAtMs: Date.now() }
  await page.route('**/api/cete/tasks*', async route => {
    const request = route.request()
    if (request.method() === 'POST') {
      const { action, taskId, message } = request.postDataJSON()
      actions.push([action, taskId, message])
      if (action === 'pause') task.status = 'paused'
      if (action === 'resume') task.status = 'running'
      if (action === 'cancel') task.status = 'cancelled'
      if (action === 'answer') {
        const { conversationId, questionId } = request.postDataJSON()
        assert.equal(conversationId, room.id)
        assert.equal(questionId, task.question.id)
        delete task.question
        task.status = 'running'
      }
      await route.fulfill({ json: { ok: true, task, delivered: 'queued' } })
      return
    }
    const visible = new URL(request.url()).searchParams.get('conversationId') === room.id && task.status !== 'cancelled'
    if (visible) taskReads++
    const rows = waiting ? [waiting, task] : [task]
    await route.fulfill({ json: { ok: true, tasks: visible ? rows : [], activeCount: visible ? rows.filter(row => row.status !== 'completed').length : 0 } })
  })
  await select(dm.name)
  await shell.locator('.cete_header_title').filter({ hasText: dm.name }).waitFor()
  await select(room.name)
  const panel = shell.getByRole('button', { name: '侧面板', exact: true })
  await shell.getByRole('button', { name: '消息工具' }).click()
  await shell.getByText('指定成员', { exact: true }).click()
  const crew = page.locator('.cete_crew_launch')
  await crew.getByRole('checkbox', { name: member.name, exact: true }).click()
  await crew.getByRole('button', { name: '放入草稿' }).click()
  await shell.getByTitle('取消本次安排').click()
  assert.equal(await input.inputValue(), '')
  await panel.click()
  await openSection(page, '概览')
  const project = shell.locator('.cete_room_tasks')
  waiting = { ...task, id: 'next', status: 'waiting', objective: 'Publish', dependsOnTaskIds: [task.id] }
  await project.getByRole('button', { name: '刷新本群任务' }).click()
  await project.getByRole('radio', { name: '进行中 2' }).waitFor()
  assert.equal(await project.locator('.cete_room_subject').first().innerText(), task.objective)
  waiting = undefined
  await project.getByRole('button', { name: '刷新本群任务' }).click()
  await project.getByRole('radio', { name: '进行中 1' }).waitFor()
  await project.locator('.cete_room_subject').click()
  await project.locator('.cete_timeline .cete_md_bot_avatar').first().waitFor()
  assert.equal(await project.locator('.cete_room_people .cete_md_bot_name').innerText(), 'Moby')
  const refreshRoom = project.getByRole('button', { name: '刷新本群任务' })
  task.status = 'pending'
  task.reviewPhase = 'review'
  await refreshRoom.click()
  await project.locator('.cete_room_people').getByText('已交稿，等待验收').waitFor()
  delete task.reviewPhase
  task.status = 'paused'
  const decision = { id: 'decision', question: 'Which data?', options: ['Orders', 'Payments'], askedAtMs: Date.now() }
  task.question = decision
  await refreshRoom.click()
  await project.getByText('Which data?').waitFor()
  assert.equal(await project.getByText('恢复', { exact: true }).count(), 0)
  await input.fill('unrelated draft')
  const question = shell.locator('.cete_bg_tasks_bar .cete_question')
  await question.getByRole('button', { name: 'Payments' }).click()
  await project.locator('.cete_question').waitFor({ state: 'detached' })
  assert.equal(await input.inputValue(), 'unrelated draft')
  await input.fill('')
  task.status = 'paused'
  task.question = { ...decision, id: 'second', options: [] }
  await refreshRoom.click()
  await project.getByRole('textbox', { name: '答复任务问题' }).fill('Free text')
  await project.getByRole('button', { name: '答复并继续' }).click()
  await question.waitFor({ state: 'detached' })
  assert.deepEqual(actions.splice(0), [['answer', task.id, 'Payments'], ['answer', task.id, 'Free text']])
  task.acceptance = { checks: { files: ['login.ts'], command: 'pnpm test' }, criteria: [], reworks: [], maxReworks: 1 }
  task.liveProgress = { reviewing: true, elapsedMs: 6000, stepCount: 2, lastActivityAtMs: Date.now() }
  await refreshRoom.click()
  await project.getByText('正在验收', { exact: true }).first().waitFor()
  assert.equal(await project.locator('.cete_room_checks strong').count(), 0)
  assert.doesNotMatch(await project.innerText(), /Invalid Date|NaN|\{count\}/)
  task.status = 'completed'
  task.acceptance.reviewer = reviewer
  task.acceptance.reviews = [{ atMs: Date.now(), outcome: 'accepted', reason: 'verified '.repeat(80), preview: 'ok', proofs: ['pnpm test · exit 0'] }]
  delete task.liveProgress
  await refreshRoom.click()
  await project.locator('.cete_room_checks').getByText('exit 0', { exact: true }).waitFor()
  assert.equal(await project.locator('.cete_room_subject').getAttribute('aria-expanded'), 'true')
  assert.match(await project.locator(':is([aria-checked=true], [aria-selected=true])').innerText(), /已结束/)
  const record = project.locator('.cete_review_entry')
  assert.equal(await record.locator('.cete_review_full').isVisible(), false)
  await page.route('**/api/cete/tasks?reviewTask=*', route => {
    const params = new URL(route.request().url()).searchParams
    assert.equal(params.get('conversationId'), room.id)
    assert.equal(params.get('file'), 'login.ts')
    return route.fulfill({ json: { text: '<b>plain text</b>' } })
  }, { times: 1 })
  await project.locator('.cete_review_plan summary').click()
  assert.equal(await project.locator('.cete_delivery_files button').count(), 1)
  await record.getByRole('button', { name: 'login.ts' }).click()
  const preview = shell.locator('.cete_file_preview[data-view=preview]')
  assert.equal(await preview.locator('pre').innerText(), '<b>plain text</b>')
  assert.ok(await shell.locator('.cete_main_chat_col').evaluate(el => el.clientWidth >= 320))
  for (const zoom of [1.25, 1.5, 1]) {
    await page.evaluate(scale => { document.body.style.zoom = scale === 1 ? '' : String(scale) }, zoom)
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    const available = await shell.evaluate(el => el.clientWidth)
    if (available <= 790) {
      assert.ok(await preview.evaluate(el => el.clientWidth >= el.parentElement.clientWidth - 2))
      assert.ok(await preview.evaluate(el => el.clientHeight >= el.parentElement.clientHeight - 2))
      assert.equal(await shell.locator('.cete_header').isVisible(), false)
    } else {
      assert.ok(await shell.locator('.cete_main_chat_col').evaluate(el => el.clientWidth >= 390))
      assert.ok(await shell.locator('.cete_header').isVisible())
      assert.ok(await preview.evaluate(el => el.clientWidth >= 358 && el.clientWidth <= el.parentElement.clientWidth - 390))
    }
    await preview.locator('[data-selected=true] .cete_icon_btn').click({ trial: true })
    assert.ok(await preview.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
  }
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    await preview.locator('[data-selected=true] .cete_icon_btn').click({ trial: true })
    assert.ok(await preview.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
  }
  await page.setViewportSize({ width: 1360, height: 850 })
  await page.keyboard.press('Escape')
  await preview.waitFor({ state: 'detached' })
  await shell.locator('.cete_proj_drawer[data-view=overview]').waitFor()
  await record.locator('.cete_delivery_files button:focus').waitFor()
  await record.getByText('验收详情', { exact: true }).click()
  assert.equal(await record.locator('.cete_review_full').isVisible(), true)
  await record.getByText('系统核对记录', { exact: true }).click()
  assert.equal(await record.locator('code').innerText(), 'pnpm test · exit 0')
  await project.locator('.cete_room_subject').click()
  assert.equal(await project.getByText('命令通过', { exact: true }).isVisible(), true)
  assert.doesNotMatch(await project.innerText(), /exit 0|verified|pnpm test/)
  task.acceptance.checks.projectCommand = 'pnpm test:integration'
  await refreshRoom.click()
  await project.getByText('命令通过', { exact: true }).waitFor({ state: 'hidden' })
  assert.equal(await project.getByText('工程验收通过', { exact: true }).count(), 0)
  task.acceptance.reviews[0].proofs.push('pnpm test:integration · exit 0')
  await refreshRoom.click()
  await project.getByText('工程验收通过', { exact: true }).waitFor()
  assert.doesNotMatch(await project.innerText(), /exit 0|verified|pnpm test/)
  delete task.acceptance
  task.status = 'running'
  await refreshRoom.click()
  await project.locator('.cete_room_people').getByText('后台执行中').waitFor()
  const path = shell.locator('.cete_proj_drawer_path')
  await path.waitFor()
  assert.equal(await path.evaluate(el => getComputedStyle(el).borderRadius), '10px')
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
  await control('恢复').waitFor()
  const pausedReads = taskReads
  await page.waitForTimeout(3300)
  assert.equal(taskReads, pausedReads, 'paused tasks must not keep the conversation poll running')
  await control('恢复').click()
  await control('暂停').waitFor()
  await input.fill('preserve this draft')
  await control('补充指令').click()
  assert.equal(await input.isVisible(), false)
  await bar.locator('.cete_steer_recipient .cete_md_bot_name').filter({ hasText: 'Moby' }).waitFor()
  assert.equal(await bar.locator('.cete_steer_recipient .cete_md_bot_chip_btn').count(), 1)
  assert.match(await bar.locator('.cete_steer_recipient').innerText(), /Check the login flow/)
  await bar.locator('input').fill('check both accounts')
  await control('提交补充').click()
  await bar.locator('input').waitFor({ state: 'detached' })
  assert.equal(await input.inputValue(), 'preserve this draft')
  await bar.locator('.cete_bg_tasks_title').click()
  await control('补充指令').click()
  await bar.locator('input').fill('room-only draft')
  await select(dm.name)
  await bar.waitFor({ state: 'detached' })
  await select(room.name)
  await bar.locator('.cete_bg_tasks_title').click()
  await control('补充指令').click()
  assert.equal(await bar.locator('input').inputValue(), '')
  await control('取消').click()
  await bar.locator('.cete_bg_tasks_title').click()
  if (process.env.CETE_SHOTS) await page.screenshot({ path: process.env.CETE_SHOTS + '/background-tasks.png' })
  await bar.getByTitle('取消任务').click()
  await bar.waitFor({ state: 'detached' })
  assert.deepEqual(actions, [
    ['pause', task.id, undefined], ['resume', task.id, undefined],
    ['steer', task.id, 'check both accounts'], ['cancel', task.id, undefined],
  ])

  // Reuse the message ID across conversations to catch disclosure state leaking between them.
  const notice = { id: 'notice-1', conversationId: room.id, taskId: task.id, fromBotId: dm.id, fromBotName: dm.name,
    kind: 'task_completed', title: 'Task done', body: '**Check passed**', read: true, createdAtMs: Date.now() }
  const completion = { key: '**[Background task completed · {id}]**\n\n{review}{body}{more}',
    params: { id: task.id, body: 'Check passed', review: '', more: '' } }
  const message = { id: 'result', seq: 1, role: 'bot', senderId: dm.id, senderName: dm.name, status: 'done',
    text: formatNotice(completion), timestampMs: Date.now(), taskReceipt: true, notice: completion,
    usage: { inputTokens: 42, outputTokens: 9 }, modelUsed: 'demo', durationMs: 200,
    steps: [{ callId: 'a', name: 'cete_dm', dmTargetId: reviewer.id, dmTargetName: reviewer.name, status: 'done',
      argsPreview: '{}', resultPreview: 'Checked', startedAtMs: 1, endedAtMs: 5 }] }
  const addressed = { id: 'addressed', seq: 0, role: 'user', timestampMs: 1,
    text: '@Moby 你好，联系 test@Moby.com，保留 `@Moby` 和 @MobyExtra' }
  await page.route('**/api/cete/messages?*', route => route.fulfill({ json: { messages: [addressed, message], hasMore: false } }))
  await page.route('**/api/cete/inbox*', route => route.fulfill({ json: { items: [notice], unreadCount: 0 } }))
  await page.route('**/api/cete/tasks*', route => route.fulfill({ json: { activeCount: 0, tasks: [
    { ...task, status: 'completed', requesterId: 'user', result: notice.body, createdAtMs: 1, updatedAtMs: 2, completedAtMs: 2 },
  ] } }))
  await checkSidebarLayouts(page)
  await page.reload()
  await select(room.name)
  const addressedBubble = shell.locator('.cete_user_text').filter({ hasText: 'test@Moby.com' })
  await addressedBubble.waitFor()
  assert.deepEqual(await addressedBubble.locator('.cete_md_bot_name').allTextContents(), ['Moby'])
  assert.equal(await addressedBubble.locator('.cete_md_bot_avatar').count(), 1)
  const details = shell.locator('.cete_process')
  await details.waitFor()
  assert.equal(await details.evaluate(el => el.open), false)
  await openSettings(shell)
  // Settings take over the whole workbench. Going back returns to the page they were opened from.
  await shell.locator('.cete_sidebar').waitFor({ state: 'hidden' })
  await shell.getByRole('tab', { name: '通知与声音' }).click()
  const sound = shell.getByRole('combobox', { name: '完成提示音' })
  assert.equal(await sound.inputValue(), 'pearl')
  for (const value of ['bubbles', 'glass', 'whale', 'breeze']) await sound.selectOption(value)
  await shell.getByRole('button', { name: '试听', exact: true }).click()
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('cete.workbench.preferences.v1')).completionSound), 'breeze')
  await shell.getByRole('tab', { name: '数据与备份' }).click()
  assert.ok(await shell.locator('.cete_set_card').evaluateAll(cards => cards.every(el => el.scrollWidth <= el.clientWidth + 1)))
  await shell.getByRole('tab', { name: '对话与输入' }).click()
  await shell.getByRole('switch', { name: '默认展开执行过程和用量' }).check()
  await page.keyboard.press('Escape')
  await shell.locator('.cete_cfg_shell').waitFor({ state: 'detached' })
  await openUtility(shell, '记忆')
  await openSettings(shell)
  await shell.getByRole('button', { name: '返回', exact: true }).click()
  assert.equal(await shell.getAttribute('data-page'), 'memory')
  await shell.locator('.cete_sidebar').waitFor()
  await page.keyboard.press('Escape')
  await shell.locator('.cete_process[open] .cete_dm_step').waitFor()
  const dmStep = shell.locator('.cete_process[open] .cete_dm_step')
  assert.equal(await dmStep.locator('button button').count(), 0)
  await dmStep.locator('.cete_dm_toggle').click()
  await dmStep.locator('.cete_dm_speaker .cete_md_bot_chip_btn').getByText(reviewer.name).waitFor()
  assert.equal(await dmStep.locator('.cete_dm_title .cete_md_bot_chip_btn, .cete_dm_quote').count(), 0)
  await dmStep.locator('.cete_dm_reply').getByText('Checked').waitFor()
  await dmStep.locator('.cete_dm_toggle').press('Enter')
  assert.equal(await dmStep.locator('.cete_dm_toggle').getAttribute('aria-expanded'), 'false')
  assert.match(await shell.locator('.cete_msg_meta').innerText(), /输入 42 tokens.*输出 9 tokens/)
  await details.locator(':scope > summary').press('Enter')
  await shell.locator('.cete_process:not([open])').waitFor()
  assert.doesNotMatch(await shell.locator('.cete_msg_meta').innerText(), /输入 42 tokens/)
  await select(dm.name)
  await shell.locator('.cete_process[open]').waitFor()
  message.steps[0].argsPreview = JSON.stringify({ bot: reviewer.name, message: 'Check queue order' })
  await page.reload()
  await select(room.name)
  await shell.locator('.cete_process[open]').waitFor()
  await dmStep.locator('.cete_dm_toggle').click()
  await dmStep.locator('.cete_dm_quote').getByText('Check queue order').waitFor()
  assert.deepEqual(await dmStep.locator('.cete_dm_speaker .cete_md_bot_name').allTextContents(), [dm.name, reviewer.name])
  await dmStep.locator('.cete_dm_toggle').click()
  await dmStep.locator('.cete_dm_title .cete_md_bot_chip_btn').getByText(reviewer.name).waitFor()
  const inboxButton = shell.locator('.cete_nav_inbox_btn')
  const pending = { ...task, status: 'paused', question: { ...decision, id: 'inbox-question' } }
  const questionNotice = { ...notice, id: pending.question.id, read: false, kind: 'task_question', body: decision.question }
  let answered = false
  await page.route('**/api/cete/inbox*', route => answered ? route.fallback() :
    route.fulfill({ json: { items: [questionNotice], unreadCount: 1 } }))
  await page.route('**/api/cete/tasks*', async route => {
    if (answered) return route.fallback()
    const request = route.request()
    if (request.method() === 'GET') return route.fulfill({ json: { activeCount: 1, tasks: [pending] } })
    assert.deepEqual(request.postDataJSON(), {
      action: 'answer', conversationId: room.id, taskId: task.id, questionId: questionNotice.id, message: 'Orders',
    })
    answered = true
    await route.fulfill({ json: { ok: true } })
  })
  await inboxButton.click()
  await shell.getByRole('tab', { name: /^通知/ }).click()
  const inboxQuestion = shell.locator('.cete_inbox_card .cete_question')
  await inboxQuestion.waitFor()
  await page.setViewportSize({ width: 360, height: 800 })
  await page.locator('.cete_shell[data-narrow=true][data-sidebar=false]').waitFor()
  assert.ok(await inboxQuestion.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
  await inboxQuestion.getByRole('button', { name: 'Orders' }).click()
  await inboxQuestion.waitFor({ state: 'detached' })
  assert.ok(answered)
  await page.setViewportSize({ width: 1360, height: 850 })
  await shell.getByText('展开全文', { exact: true }).click()
  await shell.locator('.cete_inbox_body strong').waitFor()
  await shell.getByText('前往会话', { exact: true }).click()
  await shell.locator('.cete_result_focus[data-cete-message="result"]').waitFor()
  await inboxButton.click()
  await shell.getByRole('tab', { name: /^通知/ }).click()
  await shell.locator('.cete_inbox_body').waitFor()
  notice.taskId = 'task-removed'
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await shell.locator('.cete_inbox_title').filter({ hasText: '完成了后台任务' }).waitFor()
  await shell.getByText('前往会话', { exact: true }).click()
  await shell.getByText('返回通知', { exact: true }).click()
  await shell.locator('.cete_inbox_body').waitFor()
  await shell.locator('.cete_tasks_panel [role=tab]').nth(1).press('ArrowLeft')
  const newTask = shell.getByRole('button', { name: '新建任务', exact: true })
  await newTask.waitFor()
  assert.equal(await shell.locator('.cete_task_create').count(), 0)
  await newTask.click()
  const objective = shell.getByRole('textbox', { name: '任务内容' })
  await page.waitForFunction(() => document.activeElement?.matches('.cete_task_create input[type=text]'))
  await objective.fill('核对表格')
  await shell.locator('.cete_page_head').getByRole('button', { name: '收起', exact: true }).click()
  await newTask.click()
  assert.equal(await objective.inputValue(), '核对表格')
  await shell.locator('.cete_timeline_toggle').click()
  await shell.locator('.cete_timeline').waitFor()
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  for (const width of [768, 390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    await page.waitForFunction(() => {
      const box = document.querySelector('.cete_task_inspect input')
      if (!box || box.clientWidth > 22 || (box.parentElement.clientHeight < 44 && innerWidth < 768)) return false
      const panel = document.querySelector('.cete_tasks_panel')
      return panel && [panel, ...panel.querySelectorAll('.cete_tasks_list,article,.cete_task_create')]
        .every(el => el.scrollWidth <= el.clientWidth + 1)
    })
  }
  // An in-flight mutation refreshes the filter it started under.
  const deletion = gate()
  await page.route('**/api/cete/tasks', async route => {
    if (route.request().method() !== 'POST') return route.fallback()
    await deletion.promise
    await route.fulfill({ json: { ok: true } })
  })
  const completed = shell.locator('.cete_task_filters').getByRole('radio').last()
  await shell.getByRole('button', { name: '删除记录' }).click()
  assert.equal(await completed.isDisabled(), true)
  deletion.release()
  await completed.click()
  assert.equal(await completed.getAttribute('aria-checked'), 'true')
  // A slow write must outlive the six-second schedule refresh without freezing the controls.
  await page.setViewportSize({ width: 1280, height: 900 })
  const schedule = { id: 'schedule-test', name: 'Slow write', botId: dm.id, enabled: false, intervalMinutes: 60, prompt: 'Test' }
  const started = gate()
  const finish = gate()
  await page.route('**/api/cete/schedules', async route => {
    const write = route.request().method() === 'POST'
    if (write) {
      started.release()
      await finish.promise
    }
    await route.fulfill({ json: { tasks: [write ? { ...schedule, name: 'Write completed' } : schedule], runs: [] } })
  })
  await openUtility(shell, '定时任务')
  const row = shell.locator('.cete_cfg_card').filter({ hasText: 'Slow write' })
  await row.getByRole('button', { name: '现在运行' }).click()
  await started.promise
  try {
    await page.waitForTimeout(6250)
    assert.equal(await row.getByRole('button', { name: '编辑' }).isDisabled(), true)
  } finally {
    finish.release()
  }
  const updated = shell.locator('.cete_cfg_card').filter({ hasText: 'Write completed' })
  await updated.getByRole('button', { name: '编辑' }).click()
  const editor = shell.getByRole('dialog', { name: '编辑定时任务' })
  assert.equal(await editor.getByLabel('任务名称').inputValue(), 'Write completed')
  assert.equal(await editor.getByLabel('间隔（分钟）').inputValue(), '60')
  await editor.getByRole('button', { name: '取消' }).click()
  await editor.waitFor({ state: 'detached' })
  assert.deepEqual(errors, [])
  console.log('Conversations, queue, tasks and settings OK')
} finally {
  await close()
}
