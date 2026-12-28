// Several members replying at the same time, on a disposable host with a local model that answers on command.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { chromium } from 'playwright'

const url = process.env.CETE_WEB_URL
assert.ok(url && ['localhost', '127.0.0.1'].includes(new URL(url).hostname))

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

const browser = await chromium.launch(process.env.CETE_BROWSER_CHANNEL ? { channel: process.env.CETE_BROWSER_CHANNEL } : {})
try {
  for (const locale of ['zh-CN', 'en-US']) {
    const zh = locale === 'zh-CN'
    calls.length = 0
    const page = await browser.newPage({ locale, viewport: { width: 1360, height: 850 }, deviceScaleFactor: 2 })
    page.setDefaultTimeout(10000)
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
    if (!zh) await page.addInitScript(() => localStorage.setItem('cete.locale', 'en'))
    await page.goto(url)
    const proceed = page.getByRole('button', { name: /^(Continue|继续)$/, disabled: false }).first()
    const mask = page.locator('[role=presentation] > [aria-hidden=true]').first()
    await page.addLocatorHandler(mask, async () => {
      if (await proceed.isVisible()) await proceed.click({ timeout: 600 }).catch(() => {})
      else await mask.click({ position: { x: 4, y: 4 } })
    }, { noWaitAfter: true })
    const open = page.getByRole('button', { name: 'Cete', exact: true }).first()
    await open.waitFor()
    const add = body => page.evaluate(async payload => {
      const response = await fetch('/api/cete/bots-save', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
      if (!response.ok) throw Error('Create failed: ' + response.status)
      return (await response.json()).bot.id
    }, body)
    // Suites share one host in CI, so these names must not belong to a starter agent or another suite.
    const suffix = zh ? '-zh' : '-en'
    const names = ['Pair-one' + suffix, 'Pair-two' + suffix]
    const [first, second] = names
    const ids = []
    for (const name of names) {
      ids.push(await add({ name, kind: 'bot', mode: 'chat', memoryWritePolicy: 'manual',
        modelConfig: { source: 'custom', model: name, baseUrl: `http://127.0.0.1:${server.address().port}/v1` } }))
    }
    const room = 'Pair-room' + suffix
    await add({ name: room, kind: 'room', memberIds: ids, avatarPreset: zh ? 'pod-reef' : 'letter', avatarEmoji: 'P', roomMode: 'relay', memoryWritePolicy: 'manual' })
    const enter = async () => {
      await page.reload()
      await open.click()
      await shell.locator('.cete_item').filter({ hasText: room }).first().click()
    }
    await enter()
    const avatar = zh ? '.cete_av svg' : '.cete_av_letter'
    for (const root of ['.cete_item[data-channel=true][data-selected=true]', '.cete_session_select']) {
      const tile = shell.locator(root).locator(avatar)
      await tile.waitFor({ state: 'visible' })
      if (!zh) assert.equal(await tile.getAttribute('data-text'), 'P')
    }

    const input = shell.locator('.cete_composer_input')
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
    await input.fill(`@${first} @${second} once more`)
    await plan.waitFor()
    assert.ok(await plan.evaluate(node => node.scrollWidth <= node.clientWidth + 1))
    assert.deepEqual(errors, [])
    await page.close()
  }
  console.log('Simultaneous replies, stages, reload, stop and the reply plan OK in both languages')
} finally {
  await browser.close()
  server.closeAllConnections()
  server.close()
}
