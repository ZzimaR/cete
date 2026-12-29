// End-to-end extension test. Only the local fixture page, private test window and example MCP process are used.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { _electron as electron } from 'playwright'

const profile = mkdtempSync(join(tmpdir(), 'cete-devices-'))
const title = 'Cete test ' + randomUUID()
const executable = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
const marker = join(profile, 'invoked')
const fixture = String.raw`
Add-Type -AssemblyName PresentationFramework
$window = New-Object System.Windows.Window
$window.Title = $env:CETE_TEST_TITLE
[System.Windows.Automation.AutomationProperties]::SetName($window, $env:CETE_TEST_TITLE)
$window.Width = 240
$window.Height = 125
$button = New-Object System.Windows.Controls.Button
$button.Content = 'Test button'
$button.Add_Click({ [IO.File]::WriteAllText($env:CETE_TEST_FILE, 'ok') })
$window.Content = $button
$window.Show()
$window.Hide()
[void]$window.ShowDialog()
`
const requests = []
const results = []
const server = createServer(async (req, res) => {
  requests.push(req.url)
  if (req.url === '/fixture') {
    res.setHeader('Content-Type', 'text/html')
    return res.end('<title>Fixture</title><body>Evidence 316<a href="/source">Source</a><img src="/image"><script>document.body.innerText="script ran"</script></body>')
  }
  if (req.url !== '/v1/chat/completions') { res.statusCode = 404; return res.end() }
  let body = ''
  for await (const chunk of req) body += chunk
  const input = JSON.parse(body)
  const done = input.messages.filter(message => message.role === 'tool')
  const plan = [['ext_reader', { url: origin + '/fixture' }], ['ext_count', { text: 'sample evidence report' }],
    ['ext_window', {}], ['ext_window', { button: 'Test button' }],
    // Both need the ripgrep binary that is packaged beside the worker.
    ['glob', { pattern: '*.md' }], ['grep', { pattern: '^evidence \\d+$' }]]
  const step = plan[done.length]
  if (done.length) results.push(done.at(-1).content)
  const enabled = input.tools?.some(tool => tool.function.name === step?.[0])
  const delta = step && enabled ? { tool_calls: [{ id: 'test' + done.length, index: 0, type: 'function',
    function: { name: step[0], arguments: JSON.stringify(step[1]) } }] } : { content: step ? 'Missing ' + step[0] : 'Completed' }
  res.setHeader('Content-Type', 'text/event-stream')
  res.end('data: ' + JSON.stringify({ choices: [{ delta, finish_reason: delta.tool_calls ? 'tool_calls' : 'stop' }] }) + '\n\ndata: [DONE]\n\n')
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const origin = 'http://127.0.0.1:' + server.address().port
const roles = ['bot-assistant']
const configuration = [
  { type: 'browser', id: 'reader', roles, origins: [origin] },
  { type: 'mcp', id: 'count', roles, command: process.execPath, args: [resolve(import.meta.dirname, '../examples/word-count.mjs')],
    tool: 'count_words', description: 'Count words',
    parameters: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false } },
  { type: 'computer', id: 'window', roles, executable, title, buttons: ['Test button'] },
]
writeFileSync(join(profile, 'extensions.json'), JSON.stringify(configuration))
const child = spawn(executable, ['-NoProfile', '-NonInteractive', '-STA', '-Command', fixture], {
  windowsHide: true, env: { ...process.env, DEEPSEEK_API_KEY: '', CETE_TEST_TITLE: title, CETE_TEST_FILE: marker },
})
let app
try {
  app = await electron.launch({
    executablePath: resolve('apps/desktop/out/Cete-win32-x64/Cete.exe'), args: ['--lang=zh-CN'],
    env: { ...process.env, DEEPSEEK_API_KEY: '', CETE_DESKTOP_PROFILE: profile },
  })
  const page = await app.firstWindow()
  await page.locator('.cete_shell').waitFor({ timeout: 10000 })
  await page.evaluate(async origin => {
    await window.ceteDesktop.saveSettings({ upsertCustomProvider: { name: 'Local fixture', baseUrl: origin + '/v1',
      model: 'local-test', protocol: 'openai', apiKey: 'test-local-fixture' }, activateCustomProvider: true })
  }, origin)
  const workspace = join(profile, 'data', 'workspaces', 'bots', 'bot-assistant')
  mkdirSync(workspace, { recursive: true })
  writeFileSync(join(workspace, 'note.md'), 'title\r\nevidence 316\r\n')
  const outcomes = []
  let finished = false
  const answer = page.evaluate(async () => {
    const result = await fetch('/api/cete/send', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ botId: 'bot-assistant', text: 'Check evidence.', stream: false }) })
    return await result.text()
  }).finally(() => { finished = true })
  for (let i = 0; !finished && i < 350; i++) {
    await delay(100)
    const item = await page.evaluate(async () => (await (await fetch('/api/cete/attention')).json()).approvals[0])
    if (!item) continue
    assert.equal(item.tool, ['ext_reader', 'ext_count', 'ext_window', 'ext_window'][outcomes.length])
    assert.equal(item.canRemember, false)
    const detail = JSON.parse(item.detail)
    if (item.tool === 'ext_window') {
      assert.deepEqual(detail.target, [executable, title])
      assert.deepEqual(detail.arguments, outcomes.length === 2 ? {} : { button: 'Test button' })
    }
    outcomes.push(item.tool)
    await page.evaluate(async id => {
      const res = await fetch('/api/cete/attention', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, decision: 'allow' }) })
      if (!res.ok) throw Error('Approval failed')
    }, item.id)
  }
  assert.ok(finished, 'Turn did not complete')
  const response = await answer
  assert.match(response, /Completed/)
  assert.equal(outcomes.length, 4)
  assert.match(results[0], /Evidence 316/)
  assert.match(results[0], /\/source/)
  assert.ok(!requests.includes('/image'))
  assert.match(results[1], /Words: 3/)
  assert.match(results[2], /Test button/)
  assert.match(results[3], /Invoked/)
  assert.ok(existsSync(marker))
  assert.equal(results[4], 'note.md')
  assert.equal(results[5], 'note.md\n2: evidence 316')
  console.log('Packaged desktop: four approved calls, isolated page, MCP plugin, Windows inspection, button and file search OK')
} finally {
  await app?.close()
  child.kill()
  server.close()
  rmSync(profile, { recursive: true, force: true, maxRetries: 4 })
}
