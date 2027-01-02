// Several members replying at the same time, with a local model that answers on command.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { openApp } from './app.mjs'

const calls = []
const server = createServer(async (req, res) => {
  const data = []
  for await (const chunk of req) data.push(chunk)
  const { model, messages } = JSON.parse(Buffer.concat(data))
  const send = (content, finish) => res.write('data: ' + JSON.stringify({ choices: [{ delta: { content }, finish_reason: finish ?? null }] }) + '\n\n')
  res.writeHead(200, { 'Content-Type': 'text/event-stream' })
  send(`${model} is writing.`)
  calls.push({ model, input: JSON.stringify(messages), finish(text) { send(' ' + text, 'stop'); res.end('data: [DONE]\n\n') } })
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')

try {
  for (const language of ['zh-CN', 'en-US']) {
    const zh = language === 'zh-CN'
    calls.length = 0
    const { page, connect, close } = await openApp({ language })
    try {
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    const shell = page.locator('.cete_shell')
    const shot = async name => {
      if (!process.env.CETE_VISUAL_DIR) return
      await page.waitForTimeout(250) // Let entrance fades finish.
      await mkdir(process.env.CETE_VISUAL_DIR, { recursive: true })
      await page.screenshot({ path: join(process.env.CETE_VISUAL_DIR, `${zh ? 'zh' : 'en'}-${name}.png`) })
    }
    const call = async (model, count) => {
      const end = Date.now() + 10000
      while (calls.filter(item => item.model === model).length < count) {
        assert.ok(Date.now() < end, `${model} was not asked`)
        await page.waitForTimeout(50)
      }
      return calls.filter(item => item.model === model)[count - 1]
    }
    const add = body => page.evaluate(async payload => {
      const response = await fetch('/api/cete/bots-save', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
      if (!response.ok) throw Error('Create failed: ' + response.status)
      return (await response.json()).bot.id
    }, body)
    const names = ['Pair-one', 'Pair-two']
    const [first, second] = names
    const { provider } = await connect(`http://127.0.0.1:${server.address().port}`, names)
    const ids = []
    for (const name of names) {
      ids.push(await add({ name, kind: 'bot', mode: 'chat', memoryWritePolicy: 'manual',
        modelConfig: { source: 'dsh', provider, model: name } }))
    }
    const room = 'Pair-room'
    await add({ name: room, kind: 'room', memberIds: ids, avatarPreset: 'pod-reef', memoryWritePolicy: 'manual' })
    const enter = async () => {
      await page.reload()
      await shell.locator('.cete_item').filter({ hasText: room }).first().click()
    }
    await enter()
    for (const root of ['.cete_item[data-channel=true][data-selected=true]', '.cete_session_select']) {
      await shell.locator(root).locator('.cete_av svg').waitFor({ state: 'visible' })
    }

    // Room limits stay editable. Per-message tasks live only in the composer.
    await shell.getByRole('button', { name: zh ? '群聊面板' : 'Room panel', exact: true }).click()
    const editor = page.locator('#cete-editor')
    const advanced = editor.getByText(zh ? '高级设置' : 'Advanced', { exact: true })
    await advanced.click()
    const limits = editor.getByRole('spinbutton')
    await limits.first().waitFor()
    assert.equal(await limits.count(), 2)
    const gap = await advanced.evaluate(summary =>
      summary.nextElementSibling.getBoundingClientRect().top - summary.getBoundingClientRect().bottom)
    assert.ok(gap >= 12, 'leave space between the expanded heading and its fields')
    assert.equal(await editor.getByText(/协作模式|Collaboration mode|总管统筹|Roundtable|Single round/).count(), 0)
    if (process.env.CETE_VISUAL_DIR) {
      for (const width of [900, 640, 420]) {
        await page.setViewportSize({ width, height: 850 })
        await page.emulateMedia({ colorScheme: width === 900 ? 'light' : 'dark' })
        await limits.last().scrollIntoViewIfNeeded()
        await shot('room-limits-' + width)
      }
      await page.setViewportSize({ width: 1360, height: 850 })
      await page.emulateMedia({ colorScheme: 'light' })
    }
    await page.getByRole('button', { name: zh ? '取消' : 'Cancel', exact: true }).click()
    await shell.getByRole('button', { name: zh ? '消息工具' : 'Message tools' }).click()
    const tasks = page.getByRole('group', { name: zh ? '本条安排' : 'This message', exact: true })
    await tasks.getByText(zh ? '交付验收' : 'Review delivery', { exact: true }).waitFor()
    assert.deepEqual(await tasks.locator('b').allTextContents(), zh ? ['指定成员', '交付验收'] : ['Choose members', 'Review delivery'])
    await shot('arrangements')
    await page.keyboard.press('Escape')

    const input = shell.locator('.cete_composer_input')
    assert.match(await input.getAttribute('placeholder'), zh ? /按需分工/ : /split the work/)
    const plan = shell.locator('.cete_reply_order')
    const live = shell.locator('.cete_turn[data-live=true]')
    const turns = shell.locator('.cete_turn[data-role=bot] .cete_turn_name')
    const together = zh ? `${first}和${second} 会同时回复` : `${first} and ${second} will reply at the same time`
    const inOrder = zh ? `依次回复：${first} → ${second}` : `Replying in order: ${first} → ${second}`

    // The plan is visible before sending, and one click changes it.
    await input.fill(`@${first} hello`)
    assert.equal(await plan.count(), 0, 'one member needs no plan')
    await input.fill(zh ? `@${first}、@${second} 比较两个方案` : `@${first} and @${second} compare both options`)
    await plan.getByText(together, { exact: true }).waitFor()
    await shot('plan')
    await plan.getByRole('button').click()
    await plan.getByText(inOrder, { exact: true }).waitFor()
    // Editing an existing plan must not keep a member who was explicitly excluded.
    await input.fill(zh ? `@${first} 修复，不要让 @${second} 参与` : `@${first} fix it without @${second}`)
    await plan.getByText(zh ? `只有 ${first} 会回复` : `Only ${first} will reply`, { exact: true }).waitFor()
    assert.equal(await plan.getByRole('button').count(), 0)
    await input.fill(zh ? `@${first} 写方案，然后 @${second} 复核` : `@${first} draft it, then @${second} review it`)
    await plan.getByText(inOrder, { exact: true }).waitFor()
    await plan.getByRole('button').click()
    await plan.getByText(together, { exact: true }).waitFor()
    await input.press('Enter')

    // Both replies are live, in the order they were addressed.
    const [a, b] = [await call(first, 1), await call(second, 1)]
    await live.nth(1).getByText(`${second} is writing.`).waitFor()
    await live.nth(0).getByText(`${first} is writing.`).waitFor()
    assert.equal(await shell.locator('.cete_relay_ribbon .cete_relay_active').count(), 2)
    await shot('both-live')

    // The second one finishes first and stays in second place.
    b.finish('Second is done.')
    await shell.locator('.cete_turn:not([data-live])').getByText('Second is done.').waitFor()
    assert.equal(await live.count(), 1)
    assert.deepEqual(await turns.allTextContents(), names)
    assert.equal(await shell.locator('.cete_relay_ribbon .cete_relay_active').count(), 1)
    await shot('one-done')

    // Reopening the page keeps the unfinished reply.
    await enter()
    await live.getByText(`${first} is writing.`).waitFor()
    assert.deepEqual(await turns.allTextContents(), names)
    a.finish('First is done.')
    await shell.locator('.cete_turn').getByText('First is done.').waitFor()
    await live.waitFor({ state: 'detached' })
    assert.deepEqual(await turns.allTextContents(), names)
    const left = locator => locator.evaluate(el => Math.round(el.getBoundingClientRect().left))
    const portraits = shell.locator('.cete_turn_head > .cete_profile_trigger')
    const inset = await left(shell.locator('.cete_composer textarea'))
    for (const i of [0, 1]) {
      const portraitRight = await portraits.nth(i).evaluate(el => el.getBoundingClientRect().right)
      assert.ok(portraitRight <= inset - 8, 'Both portraits sit in the margin')
      assert.equal(await left(turns.nth(i)), inset, 'Both names align with the composer text')
      assert.equal(await left(shell.locator('.cete_turn_body .cete_md').nth(i)), inset, 'Both replies align with the composer text')
    }

    // "Then" makes the second member wait and read the first result.
    await input.fill(zh ? `@${first} 写方案，然后 @${second} 复核` : `@${first} draft it, then @${second} review it`)
    await plan.getByText(inOrder, { exact: true }).waitFor()
    await input.press('Enter')
    const draft = await call(first, 2)
    await live.getByText(`${first} is writing.`).waitFor()
    assert.equal(await live.count(), 1)
    assert.equal(calls.filter(item => item.model === second).length, 1)
    draft.finish('The draft.')
    const review = await call(second, 2)
    assert.ok(review.input.includes('The draft.'))
    review.finish('Reviewed.')
    await shell.locator('.cete_turn').getByText('Reviewed.').waitFor()

    // One stop ends every live reply and keeps what each had written.
    await input.fill(`@${first} @${second} again`)
    await input.press('Enter')
    await Promise.all([call(first, 3), call(second, 3)])
    await live.nth(1).getByText(`${second} is writing.`).waitFor()
    await shell.locator('.cete_stop_run').click()
    await live.first().waitFor({ state: 'detached' })
    assert.deepEqual((await turns.allTextContents()).slice(-2), names)
    assert.equal(await shell.locator('.cete_turn').getByText('is writing.', { exact: false }).count() >= 2, true)
    await shot('stopped')

    // The plan fits on a phone.
    await page.setViewportSize({ width: 375, height: 800 })
    assert.equal(await left(portraits.first()), await left(shell.locator('.cete_turn_body .cete_md').first()),
      'Narrow windows give the full width back to the message')
    await input.fill(`@${first} @${second} once more`)
    await plan.waitFor()
    assert.ok(await plan.evaluate(node => node.scrollWidth <= node.clientWidth + 1))
    assert.deepEqual(errors, [])
    } finally { await close() }
  }
  console.log('Simultaneous replies, stages, reload, stop and the reply plan OK in both languages')
} finally {
  server.closeAllConnections()
  server.close()
}
