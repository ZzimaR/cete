import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import { ExtensionRegistry } from '../src/extensions/registry.ts'

const demoServer = resolve(dirname(fileURLToPath(import.meta.url)), '../examples/mcp-app-demo.mjs')

test('MCP Apps protocol discovers _meta.ui.resourceUri, reads ui:// HTML, and gates app tool calls', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'cete-mcp-apps-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  const registry = new ExtensionRegistry(dir, {
    choose: async () => undefined,
    share: async () => {},
    seal: text => Buffer.from(text, 'utf8').toString('base64'),
    open: text => Buffer.from(text, 'base64').toString('utf8'),
    update: () => {},
  })

  // 1. Test stdio MCP App demo server
  const tested = await registry.manage({
    action: 'test',
    draft: { id: 'demo_ui', command: process.execPath, args: [demoServer] },
  })
  assert.equal(tested.error, undefined)
  assert.ok(tested.ticket)
  const tool = tested.tested?.tools[0]
  assert.equal(tool?.name, 'show_metrics')
  assert.equal(tool?.uiResourceUri, 'ui://cete/demo-metrics')
  assert.ok(tool?.toolName?.startsWith('ext_mcp_demo_ui_show_metrics_'))

  // 2. Save & enable
  const saved = await registry.manage({
    action: 'save',
    ticket: tested.ticket!,
    roles: ['bot-assistant'],
    selected: ['show_metrics'],
  })
  assert.equal(saved.error, undefined)
  assert.equal(saved.servers[0]?.tools[0]?.uiResourceUri, 'ui://cete/demo-metrics')

  // 3. Read authorized ui:// resource
  const readOk = await registry.manage({
    action: 'read-app',
    serverId: 'demo_ui',
    uri: 'ui://cete/demo-metrics',
  })
  assert.equal(readOk.error, undefined)
  assert.equal(readOk.appContent?.uri, 'ui://cete/demo-metrics')
  assert.match(readOk.appContent?.html ?? '', /Demo Metrics/)

  // 4. Reject undeclared ui:// resource URI
  const readDenied = await registry.manage({
    action: 'read-app',
    serverId: 'demo_ui',
    uri: 'ui://cete/secret-other',
  })
  assert.ok(readDenied.error)
  assert.equal(readDenied.appContent, undefined)

  // 5. Call authorized tool from sandbox app bridge
  const callOk = await registry.manage({
    action: 'call-app-tool',
    serverId: 'demo_ui',
    tool: 'show_metrics',
    args: { project: 'cete' },
  })
  assert.equal(callOk.error, undefined)
  assert.match(callOk.appToolResult?.text ?? '', /"project":"cete"/)

  // 6. Reject unauthorized tool name
  const callDenied = await registry.manage({
    action: 'call-app-tool',
    serverId: 'demo_ui',
    tool: 'nonexistent_tool',
    args: {},
  })
  assert.ok(callDenied.error)
  assert.equal(callDenied.appToolResult, undefined)

  // 7. Reject when server is disabled
  await registry.manage({
    action: 'set',
    id: 'demo_ui',
    enabled: false,
    roles: ['bot-assistant'],
    selected: ['show_metrics'],
  })
  const disabledRead = await registry.manage({
    action: 'read-app',
    serverId: 'demo_ui',
    uri: 'ui://cete/demo-metrics',
  })
  assert.ok(disabledRead.error)
})
