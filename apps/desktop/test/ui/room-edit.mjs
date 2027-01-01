// Two scripted models use the room's real file tools. Only the editor may write.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { openApp } from './app.mjs'

const cwd = await mkdtemp(join(await realpath(tmpdir()), 'cete-room-edit-'))
const file = 'charge.mjs'
const path = join(cwd, file)
const broken = 'export const charge = (units, price, credit) => units * price + credit'
const fixed = broken.replace('+ credit', '- credit')
const handoff = 'Updated the credit calculation in charge.mjs.'
const verdict = 'Verified in charge.mjs that credit is subtracted. For 17 units at 13 with 9 credit, the total is 212.'
const models = ['fixture-editor', 'fixture-reviewer']
const calls = []
const tool = (id, name, args = {}) => ({ tool_calls: [{ index: 0, id, type: 'function',
  function: { name, arguments: JSON.stringify({ file_path: file, ...args }) } }] })

function reply({ model, messages, tools = [], reasoning_effort }) {
  assert.equal(reasoning_effort, model === models[0] ? 'low' : 'max')
  const names = tools.map(t => t.function.name)
  const last = messages.at(-1)
  calls.push(model)
  assert.ok(names.includes('read'))
  if (model === models[0]) {
    assert.ok(names.includes('edit'))
    if (calls.length === 1) return tool('before', 'read')
    assert.equal(last.role, 'tool')
    if (calls.length === 2) {
      assert.ok(last.content.includes(broken), last.content)
      return tool('repair', 'edit', { old_string: '+ credit', new_string: '- credit' })
    }
    assert.equal(calls.length, 3)
    assert.match(last.content, /Saved charge\.mjs/)
    return { content: handoff }
  }
  assert.equal(model, models[1])
  assert.ok(!names.includes('edit') && !names.includes('write'))
  if (calls.length === 4) {
    assert.ok(JSON.stringify(messages).includes(handoff))
    return tool('after', 'read')
  }
  assert.equal(calls.length, 5)
  assert.equal(last.role, 'tool')
  assert.equal(last.tool_call_id, 'after')
  assert.ok(last.content.includes(fixed), last.content)
  assert.ok(!last.content.includes(broken))
  return { content: verdict }
}

let failure
const server = createServer(async (req, res) => {
  if (req.url === '/v1/models') {
    return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ data: [
      { id: models[0], supported_reasoning_efforts: ['low', 'medium', 'high'] },
      { id: models[1], supported_reasoning_levels: [{ effort: 'low' }, { effort: 'high' }, { effort: 'max' }] },
    ] }))
  }
  if (req.url !== '/v1/chat/completions') return res.writeHead(404).end()
  let delta
  try {
    let raw = ''
    for await (const part of req) raw += part
    delta = reply(JSON.parse(raw))
  } catch (error) {
    // Surface assertion failures to the test so its cleanup still closes the app and workspace.
    failure ??= error
    delta = { content: 'Fixture failed' }
  }
  const finish_reason = delta.tool_calls ? 'tool_calls' : 'stop'
  res.writeHead(200, { 'Content-Type': 'text/event-stream' })
  res.end('data: ' + JSON.stringify({ choices: [{ delta, finish_reason }] }) + '\n\ndata: [DONE]\n\n')
})

try {
  await writeFile(path, broken + '\n')
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { page, connect, close } = await openApp({ language: 'en-US' })
  try {
    const { provider } = await connect('http://127.0.0.1:' + server.address().port, models)
    await page.evaluate(async ({ cwd, provider, models }) => {
      const { effortCatalog } = await window.ceteDesktop.testConnection({ provider })
      if (!effortCatalog) throw Error('Missing model capabilities')
      await window.ceteDesktop.saveSettings({ updateProvider: { id: provider, models, effortCatalog } })
      const add = async body => {
        const response = await fetch('/api/cete/bots-save', { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ memoryWritePolicy: 'manual', ...body }) })
        if (!response.ok) throw Error('Create failed: ' + response.status)
        return (await response.json()).bot.id
      }
      const memberIds = []
      for (const [i, name] of ['Coder', 'Reviewer'].entries()) {
        memberIds.push(await add({ name, kind: 'bot', mode: 'agent', permissionPreset: i ? 'read-only' : 'auto',
          modelConfig: { source: 'dsh', provider, model: models[0] } }))
      }
      await add({ name: 'Invoice team', kind: 'room', memberIds, cwd, workspaceWriteCwds: [cwd] })
    }, { cwd, provider, models })
    await page.reload()
    await page.locator('.cete_item').filter({ hasText: 'Invoice team' }).first().click()
    const settings = page.getByRole('button', { name: 'Room panel', exact: true })
    await settings.click()
    const editor = page.locator('#cete-editor')
    const advanced = editor.getByText('Advanced', { exact: true })
    await advanced.click()
    const limit = editor.getByRole('spinbutton', { name: /Max turns/ })
    await limit.fill('6')
    await advanced.click()
    const picker = editor.getByRole('button', { name: 'Model for Reviewer' })
    const dial = page.locator('.cete_effort_menu:popover-open')
    const level = name => editor.getByRole('button', { name: new RegExp('Reasoning effort of ' + name + ':') })
    await level('Coder').click()
    await dial.getByRole('button', { name: 'Low', exact: true }).click()
    await level('Coder').locator('.cete_depth[data-level=low]').waitFor()
    await picker.click()
    await page.getByRole('option', { name: /fixture-reviewer/ }).click()
    await level('Reviewer').click()
    await dial.locator('.cete_effort_water svg').waitFor()
    assert.equal(await dial.locator('.cete_effort_head, .cete_effort_reset').count(), 0)
    assert.ok((await dial.boundingBox()).height < 90)
    assert.deepEqual(await dial.locator('.cete_effort_stops button').allTextContents(), ['Low', 'High', 'Max'])
    await dial.getByRole('button', { name: 'Max', exact: true }).click()
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await editor.waitFor({ state: 'hidden' })
    await page.reload()
    await settings.click()
    await picker.filter({ hasText: models[1] }).waitFor()
    await level('Reviewer').locator('.cete_depth[data-level=max]').waitFor()
    await editor.getByRole('button', { name: 'Use the default · High' }).click()
    await level('Reviewer').locator('.cete_depth[data-level=high]').waitFor()
    await picker.filter({ hasText: models[1] }).waitFor()
    await level('Reviewer').click()
    await dial.getByRole('button', { name: 'Max', exact: true }).click()
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
    const bots = await page.evaluate(async () => (await (await fetch('/api/cete/bots')).json()).bots)
    const room = bots.find(bot => bot.name === 'Invoice team')
    assert.equal(room.maxTurns, 6)
    assert.ok(!('roomMode' in room))
    const reviewer = bots.find(bot => bot.name === 'Reviewer')
    assert.equal(reviewer.modelConfig.model, models[0])
    assert.deepEqual(room.memberModels, {
      [bots.find(bot => bot.name === 'Coder').id]: { reasoningEffort: 'low' },
      [reviewer.id]: { provider, model: models[1], reasoningEffort: 'max' },
    })
    const input = page.locator('.cete_composer_input')
    await input.fill('@Coder fix charge.mjs to subtract credit, then @Reviewer read the file and check the total for 17 units at 13 with 9 credit.')
    await page.locator('.cete_reply_order').getByText('Replying in order: Coder → Reviewer').waitFor()
    await page.locator('.cete_send[data-queue=false]').click()
    const turn = page.locator('.cete_turn:not([data-live])')
    try {
      await turn.getByText(verdict).or(turn.getByText('Fixture failed')).first().waitFor()
    } catch (error) {
      if (failure) throw failure
      console.error('Model calls', calls, 'Turn authors', await turn.locator('.cete_turn_name').allTextContents())
      console.error('Notices', await page.locator('.cete_notice_text, .cete_approval').allTextContents())
      throw error
    }
    if (failure) throw failure
    assert.deepEqual(await turn.locator('.cete_turn_name').allTextContents(), ['Coder', 'Reviewer'])
    assert.deepEqual(calls, [models[0], models[0], models[0], models[1], models[1]])
    assert.equal(await readFile(path, 'utf8'), fixed + '\n')
    const { charge } = await import(pathToFileURL(path).href)
    assert.equal(charge(17, 13, 9), 212)
    assert.equal(charge(1, 6, 6), 0)
  } finally { await close() }
  console.log('Room editor and read-only reviewer used separate models and verified the same corrected file')
} finally {
  server.closeAllConnections()
  server.close()
  await rm(cwd, { recursive: true, force: true, maxRetries: 4 })
}
