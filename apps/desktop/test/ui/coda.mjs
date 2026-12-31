import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { openApp } from './app.mjs'
import { openSettings } from './navigation.mjs'

for (const [language, colorScheme] of [['zh-CN', 'light'], ['zh-CN', 'dark'], ['en-US', 'light']]) {
  const { page, close } = await openApp({ language, colorScheme, reducedMotion: 'reduce' })
  try {
    const english = language === 'en-US'
    const shell = page.locator('.cete_shell')
    const requests = []
    page.on('request', req => {
      if (new URL(req.url()).pathname === '/api/cete/coda') requests.push(req.url())
    })
    await openSettings(shell)
    await shell.getByRole('tab', { name: english ? 'Memory' : '记忆', exact: true }).click()
    const local = shell.getByText(english ? 'Recall statements in this chat' : '在当前私聊中自动回忆', { exact: true })
    await local.waitFor()
    const section = shell.getByRole('region', { name: english ? 'How to remember what you say' : '怎么记住你说的话', exact: true })
    await section.waitFor()
    assert.doesNotMatch(await shell.innerText(), /下载模型|增强检索|向量服务|Download model|Enhanced|embedding port/i)
    for (const width of [1360, 900, 640, 420]) {
      await page.setViewportSize({ width, height: 850 })
      await section.scrollIntoViewIfNeeded()
      assert.ok(await section.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
      if (process.env.CETE_SHOTS) {
        mkdirSync(process.env.CETE_SHOTS, { recursive: true })
        await page.screenshot({ path: join(process.env.CETE_SHOTS, ['coda', language, colorScheme, width].join('-') + '.png') })
      }
    }
    assert.deepEqual(requests, [])
  } finally { await close() }
}

// Exercise a complete write and receipt through the packaged worker, outbox
// and the post-turn poll. Only the local scripted chat server can reply.
const turns = []
const server = createServer(async (req, res) => {
  if (req.url !== '/v1/chat/completions') return res.writeHead(404).end()
  let body = ''
  for await (const chunk of req) body += chunk
  turns.push(JSON.parse(body).messages)
  res.writeHead(200, { 'Content-Type': 'text/event-stream' })
  res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: 'Fixture ' + turns.length }, finish_reason: null }] }) + '\n\n')
  res.end('data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n')
})
const { page, connect, close } = await openApp()
try {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  await connect('http://127.0.0.1:' + server.address().port)
  await page.evaluate(async () => {
    const res = await fetch('/api/cete/bots-save', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Linden', kind: 'bot', mode: 'chat' }) })
    if (!res.ok) throw Error(await res.text())
  })
  await page.reload()
  await page.locator('.cete_item').filter({ has: page.getByText('Linden', { exact: true }) }).click()
  const send = async text => {
    await page.locator('.cete_composer_input').fill(text)
    await page.locator('.cete_composer_input').press('Enter')
  }
  // The sidebar can show the latest reply at the same time as the conversation.
  const thread = page.locator('.cete_thread')
  await send('记住，蓝鲸仓库的提货编号是 CX-7409。')
  const receipt = page.getByText('已保存到记忆', { exact: true })
  await receipt.waitFor()
  await send('蓝鲸仓库的提货编号是什么？')
  await thread.getByText('Fixture 2', { exact: true }).waitFor()
  await receipt.waitFor({ state: 'detached' })
  assert.equal(turns.length, 2)
  assert.match(JSON.stringify(turns[1].filter(m => m.role === 'system')), /CX-7409/)
  await send('我周一到周五搭渡轮去公司。')
  await page.getByText('可在本会话中回忆', { exact: true }).waitFor()
  await send('我怎么去公司？')
  await thread.getByText('Fixture 4', { exact: true }).waitFor()
  assert.match(JSON.stringify(turns[3].filter(m => m.role === 'system')), /搭渡轮/)
} finally {
  server.close()
  await close()
}
