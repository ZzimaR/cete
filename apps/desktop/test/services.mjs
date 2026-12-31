import { executablePath } from './packed.mjs'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { launch } from './launch.mjs'
import { createDeliveryHost } from '../../../test/fixtures/delivery-runtime.mjs'
import * as native from '../lib/test-runtime.mjs'

const profile = mkdtempSync(join(tmpdir(), 'cete-services-'))
const { store, runtime } = createDeliveryHost(native, join(profile, 'data'), async () => '')
const role = store.saveBot({ name: 'Moby', mode: 'agent' })
await runtime.dispose()
const credential = 'fixture-only-987654'
const names = []
let calls = 0
const otherRequests = []
const server = createServer(async (req, res) => {
  let text = ''
  for await (const part of req) text += part
  const body = JSON.parse(text)
  if (req.url === '/other') {
    otherRequests.push(Boolean(req.headers.authorization))
    return res.writeHead(401).end()
  }
  if (req.url === '/mcp') {
    if (req.headers.authorization !== 'Bearer ' + credential) return res.writeHead(401).end()
    res.setHeader('Content-Type', 'text/event-stream')
    const result = body.method === 'server/discover' ? { capabilities: { tools: {} } } :
      body.method === 'tools/list' ? { tools: ['lookup', 'write'].map(name => ({ name,
        description: name === 'lookup' ? 'Look up an order' : 'Update an order',
        inputSchema: { type: 'object', properties: {} } })) } :
        { content: [{ type: 'text', text: 'result-' + (++calls) }] }
    return res.end('data: ' + JSON.stringify({ jsonrpc: '2.0', id: body.id, result }) + '\n\n')
  }
  if (req.url !== '/v1/chat/completions') return res.writeHead(404).end()
  assert.ok(!text.includes(credential))
  const enabled = body.tools.map(t => t.function.name).filter(n => n.startsWith('ext_mcp_'))
  names.push(enabled)
  const done = body.messages.filter(m => m.role === 'tool')
  const tool = enabled.find(name => name.startsWith(done.length ? 'ext_mcp_orders_lookup' : 'ext_mcp_words_count_words'))
  const delta = tool && done.length < 2 ? { tool_calls: [{ id: 'svc' + done.length, index: 0, type: 'function',
    function: { name: tool, arguments: done.length ? '{}' : '{"text":"a b c"}' } }] } : { content: 'Finished' }
  res.writeHead(200, { 'Content-Type': 'text/event-stream' })
  res.end('data: ' + JSON.stringify({ choices: [{ delta, finish_reason: delta.tool_calls ? 'tool_calls' : 'stop' }] }) + '\n\ndata: [DONE]\n\n')
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const origin = 'http://127.0.0.1:' + server.address().port
let app
try {
  app = await launch({
    executablePath,
    args: ['--lang=zh-CN'], env: { ...process.env, DEEPSEEK_API_KEY: '', CETE_DESKTOP_PROFILE: profile },
  })
  const page = await app.firstWindow()
  page.setDefaultTimeout(9000)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  const shot = async name => {
    if (process.env.CETE_SHOTS) await page.screenshot({ path: join(process.env.CETE_SHOTS, name + '.png'), animations: 'disabled', scale: 'css' })
  }
  try {
    await page.locator('.cete_shell').waitFor()
    await page.evaluate(async origin => {
      await window.ceteDesktop.saveSettings({ upsertCustomProvider: { name: 'Fixture', baseUrl: origin + '/v1',
        model: 'test', protocol: 'openai', apiKey: 'fixture-only-key' }, activateCustomProvider: true })
    }, origin)
    const panel = page.locator('.cete_extensions')
    const pages = ['已安装', '插件市场', '技能', 'MCP 服务']
    const heads = () => panel.getByRole('tab').allInnerTexts()
    // Settings and the sidebar open the same content.
    await page.locator('.cete_viewer').click()
    await page.locator('.cete_viewer_options button:has(kbd)').click()
    await page.getByRole('searchbox', { name: '搜索设置' }).fill('MCP')
    await page.locator('.cete_set_tabs').getByRole('tab', { name: '插件与服务', exact: true }).click()
    await panel.getByText('还没有安装插件').waitFor()
    assert.deepEqual(await heads(), pages)
    await page.locator('.cete_set_back').click()
    await page.locator('.cete_workspace_nav [data-page=plugins]').click()
    await panel.getByText('还没有安装插件').waitFor()
    assert.deepEqual(await heads(), pages)
    await shot('empty')
    await panel.getByRole('tab', { name: '技能' }).click()
    await panel.getByRole('button', { name: '创建技能' }).waitFor()
    await shot('skills')
    await panel.getByRole('tab', { name: 'MCP 服务' }).click()
    const button = name => panel.getByRole('button', { name, exact: true }).click()
    const change = name => panel.getByRole('switch', { name, exact: true }).click()
    const checkNewEndpoint = async () => {
      const before = otherRequests.length
      await panel.getByLabel('服务地址').fill(origin + '/other')
      assert.equal(await panel.locator('[type=password]').inputValue(), '')
      await button('测试连接')
      await page.locator('.cete_extensions[aria-busy=false]').waitFor()
      assert.ok(otherRequests.length > before && !otherRequests.some(Boolean))
    }
    const list = () => page.evaluate(() => window.ceteDesktop.extensions({ action: 'list' }))
    await button('添加服务')
    // A published configuration fills the form. The missing value has to be entered before the program runs.
    const pasteWords = value => panel.getByLabel('从配置粘贴').fill(JSON.stringify({ mcpServers: { Words: { command: process.execPath,
      args: [resolve(import.meta.dirname, '../examples/word-count.mjs')], env: { WORDS_KEY: value } } } }))
    const variable = panel.getByLabel('WORDS_KEY 的值')
    const testButton = panel.getByRole('button', { name: '测试连接' })
    const needsValue = async () => {
      assert.equal(await variable.inputValue(), '')
      assert.ok(await testButton.isDisabled())
    }
    await pasteWords('<your key>')
    assert.equal(await panel.getByLabel('服务标识').inputValue(), 'words')
    await needsValue()
    // Neither manual nor pasted values may follow a change of program or arguments.
    await variable.fill(credential)
    await panel.getByLabel('启动参数（每行一个）').fill('--version')
    await needsValue()
    await pasteWords(credential)
    assert.equal(await variable.inputValue(), credential)
    const program = panel.getByPlaceholder('npx')
    await program.fill('different-program')
    await needsValue()
    await variable.fill(credential)
    await app.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
    }, process.execPath)
    await button('浏览')
    await page.locator('.cete_extensions[aria-busy=false]').waitFor()
    assert.equal(await program.inputValue(), process.execPath)
    await needsValue()
    await variable.fill(credential)
    await shot('paste')
    await button('测试连接')
    await change('Moby')
    await button('保存并启用')
    // A program that stops says why.
    await button('添加服务')
    await panel.getByLabel('从配置粘贴').fill(JSON.stringify({ command: process.execPath, args: ['-e', 'console.error("Set TOKEN first"); process.exit(1)'] }))
    await panel.getByLabel('服务标识').fill('broken')
    await button('测试连接')
    await panel.getByText('Set TOKEN first', { exact: true }).waitFor()
    await shot('failed')
    await button('返回')
    await button('添加服务')
    await panel.getByRole('radio', { name: /远程服务/ }).click()
    await panel.getByLabel('服务标识').fill('orders')
    await panel.getByLabel('服务地址').fill(origin + '/mcp')
    await panel.locator('[type=password]').fill(credential)
    await button('测试连接')
    await change('write')
    await change('Moby')
    // Retesting the same endpoint keeps the entered token and explicit tool restrictions.
    await button('测试连接')
    await page.locator('.cete_extensions[aria-busy=false]').waitFor()
    assert.equal(await panel.getByRole('switch', { name: 'write', exact: true }).isChecked(), false)
    assert.equal(await panel.getByRole('switch', { name: 'Moby', exact: true }).isChecked(), true)
    // A change of endpoint must clear the in-progress credential.
    await checkNewEndpoint()
    await panel.getByLabel('服务地址').fill(origin + '/mcp')
    await panel.locator('[type=password]').fill(credential)
    await button('测试连接')
    await panel.getByRole('switch', { name: 'write', exact: true }).waitFor()
    await shot('grant')
    await button('保存并启用')
    await panel.getByText('服务列表').waitFor()
    assert.ok(!JSON.stringify(await list()).includes(credential))
    assert.ok(!readFileSync(join(profile, 'plugins/catalog.json'), 'utf8').includes(credential))
    await shot('servers')
    const request = page.evaluate(async botId => (await fetch('/api/cete/send', { method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ botId, text: 'Check both services.', stream: false }) })).text(), role.id)
    void request.catch(() => {})
    let last = ''
    for (let i = 0; i < 2; i++) {
      let item
      for (let tries = 0; tries < 120 && !item; tries++) {
        await page.waitForTimeout(100)
        item = await page.evaluate(async id => (await (await fetch('/api/cete/attention')).json()).approvals.find(a => a.id !== id), last)
      }
      assert.ok(item, 'Expected an approval')
      last = item.id
      assert.equal(item.canRemember, false)
      assert.ok(!item.detail.includes(credential))
      await page.evaluate(id => fetch('/api/cete/attention', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, decision: 'allow' }) }).then(r => r.ok), item.id)
    }
    assert.match(await request, /Finished/)
    assert.equal(calls, 1)
    assert.equal(names[0].length, 2)
    const row = panel.locator('.cete_set_row').filter({ hasText: 'orders' })
    await row.getByText('停用', { exact: true }).click()
    await row.getByText('启用', { exact: true }).waitFor()
    assert.equal((await list()).servers.find(s => s.id === 'orders').enabled, false)
    await row.getByText('管理', { exact: true }).click()
    // The stored credential is also bound to its original endpoint.
    await checkNewEndpoint()
    await button('删除服务')
    await button('删除')
    await panel.getByText('服务列表').waitFor()
    assert.equal((await list()).servers.length, 1)
    await app.evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] })
    }, resolve('apps/desktop/official/market/review_notes'))
    await panel.getByRole('tab', { name: '已安装' }).click()
    await button('从文件夹安装')
    await panel.getByText('确认安装').waitFor()
    await shot('install')
    await button('确认安装')
    await button('添加技能')
    await panel.getByText('已创建独立副本。').waitFor()
    // The new skill is on the skills tab at once.
    await panel.getByRole('tab', { name: '技能' }).click()
    await panel.locator('.cete_skill_card').filter({ hasText: '暂未绑定智能体' }).first().waitFor()
    await panel.getByRole('tab', { name: '已安装' }).click()
    await panel.locator('.cete_plugin_card').getByRole('button', { name: /Review notes/ }).click()
    await button('创建智能体')
    await page.waitForFunction(async () => (await (await fetch('/api/cete/bots')).json()).bots.some(b => b.name.includes('Review editor')))
    await shot('plugins')
    assert.equal((await list()).plugins.length, 1)
    assert.deepEqual(errors, [])
    console.log('Packaged local and HTTP MCP, approvals, tool selection, secure storage, disable/delete, templates and skills OK')
  } catch (err) { console.log('Service test failed', String(err).slice(0,400), names, calls, errors); await shot('services-failure'); await app.evaluate(({ app }) => app.exit()).catch(() => {}); await new Promise(resolve => setTimeout(resolve, 700)); app = undefined; throw err }
} finally {
  await app?.close()
  server.close()
  rmSync(profile, { recursive: true, force: true, maxRetries: 4 })
}
