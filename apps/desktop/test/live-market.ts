// Explicit opt-in network smoke test. Never launches a package or invokes an MCP tool.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PlanChannel } from '../src/plugins/channel.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { testTempDir } from '../../../test/fixtures/cleanup.ts'
import { ExtensionRegistry } from '../src/extensions/registry.ts'

const publicServices = new Map([
  ['deepwiki', 'https://mcp.deepwiki.com/mcp'],
  ['mslearn', 'https://learn.microsoft.com/api/mcp'],
])

test('download the official catalog, verify each template and discover public tools', async t => {
  const profile = testTempDir(t, 'cete-public-market-')
  const host = {
    choose: async () => undefined, share: async () => {}, update: () => {},
    seal: () => assert.fail('No credentials'), open: () => assert.fail('No credentials'),
  }
  const registry = new ExtensionRegistry(profile, host)
  const { market, error } = await registry.manage({ action: 'market' })
  assert.ok(market?.length, error)
  for (const id of publicServices.keys()) assert.ok(market.some(item => item.id === id), id)
  for (const { id, sourceId } of market) {
    await t.test(id, async () => {
      const result = await registry.manage({ action: 'download', id, sourceId })
      assert.ok(result.ticket && result.preview, result.error)
      const installed = await registry.manage({ action: 'install', ticket: result.ticket })
      assert.equal(installed.error, undefined)
      assert.equal(installed.servers.length, 0)
      assert.equal(installed.harnesses?.length, 0)
      if (!publicServices.has(id)) return
      const [draft] = result.preview.services
      assert.deepEqual(draft, { id, url: publicServices.get(id) })
      const probe = await registry.manage({ action: 'test', draft: draft! })
      assert.ok(probe.tested?.tools.length, probe.error)
      t.diagnostic(id + ' · ' + probe.tested.tools.length + ' compatible tools')
    })
  }
  const restored = await new ExtensionRegistry(profile, host).manage({ action: 'list' })
  assert.equal(restored.plugins.length, market.length)
  assert.equal(restored.servers.length, 0)
})

test('signed catalog delivers both standalone plan packages without executing them', async t => {
  const profile = testTempDir(t, 'cete-plan-download-')
  const publisher = readFileSync(join(import.meta.dirname, '../src/plugins/publisher.pem'), 'utf8')
  const channel = new PlanChannel(profile, publisher)
  await channel.refresh()
  for (const id of ['antigravity', 'chatgpt']) {
    await channel.install(id, async pkg => {
      assert.equal(pkg.manifest.id, id)
      assert.ok(pkg.code.length && pkg.view.length)
    })
    assert.equal(new PlanChannel(profile, publisher).get(id)?.manifest.id, id)
    channel.uninstall(id)
  }
})
