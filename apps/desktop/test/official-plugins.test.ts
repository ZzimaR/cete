import { PlanChannel } from '../src/plugins/channel.ts'
import { PlanServices } from '../src/plugins/services.ts'
import { planList } from '@cete/contracts/plans.ts'
import './plan-fixture.ts'
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { marketDownload, marketIndex, officialMarketSource } from '../src/extensions/packages.ts'
import { testTempDir } from '../../../test/fixtures/cleanup.ts'
import { ExtensionRegistry } from '../src/extensions/registry.ts'

const root = join(import.meta.dirname, '../official/market')

test('the official source uses the new repository and preserves old template IDs', async t => {
  const url = 'https://raw.githubusercontent.com/ZzimaR/cete-plugins/main/market/'
  assert.equal(officialMarketSource.url, url + 'index.json')
  t.mock.method(globalThis, 'fetch', async (address: string, init: RequestInit) => {
    assert.equal(init.redirect, 'error')
    assert.ok(address.startsWith(url))
    return new Response(readFileSync(join(root, address.slice(url.length))))
  })
  const items = await marketIndex()
  const legacy = JSON.parse(readFileSync(join(import.meta.dirname, '../../../market/index.json'), 'utf8'))
  for (const row of legacy) assert.ok(items.some(item => item.id === row.id))
  for (const item of items) {
    assert.equal(item.sourceId, 'official')
    assert.ok(!planList().some(plan => plan.id === item.id))
    const plugin = await marketDownload(item)
    assert.equal(plugin.id, item.id)
    assert.equal(plugin.version, item.version)
  }
})

test('catalog URLs and runtime entry points cannot be supplied by remote metadata', async t => {
  const rows = JSON.parse(readFileSync(join(root, 'index.json'), 'utf8'))
  const row = { ...rows[0], url: 'https://other.invalid/', sourceId: 'spoof', local: true, entry: 'evil.js' }
  t.mock.method(globalThis, 'fetch', async () => Response.json([row]))
  const [item] = await marketIndex()
  assert.equal(item?.sourceId, 'official')
  assert.equal(item?.url, new URL(row.id + '/manifest.json', officialMarketSource.url).href)
  assert.equal(item?.local, undefined)
  assert.ok(item && !('entry' in item))
})

test('plan IDs are reserved and an installed template stays bound to its source across restarts', async t => {
  const profile = testTempDir(t, 'cete-plugin-origins-')
  const one = join(profile, 'one'), two = join(profile, 'two')
  let folder = one
  const host = {
    choose: async () => folder, update: () => {}, share: async () => {},
    seal: () => undefined, open: () => assert.fail('No credentials needed'),
  }
  const registry = new ExtensionRegistry(profile, host)
  assert.deepEqual(planList().map(plan => plan.id), ['chatgpt', 'antigravity'])
  const manifest = JSON.parse(readFileSync(join(root, 'review_notes/manifest.json'), 'utf8'))
  for (const dir of [one, two]) {
    mkdirSync(dir)
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest))
  }
  const first = await registry.manage({ action: 'folder' })
  assert.ok(first.ticket)
  assert.ok(!(await registry.manage({ action: 'install', ticket: first.ticket })).error)
  const reopened = new ExtensionRegistry(profile, host)
  assert.ok((await reopened.manage({ action: 'folder' })).ticket)
  folder = two
  assert.ok((await reopened.manage({ action: 'folder' })).error)
  await reopened.manage({ action: 'uninstall', id: manifest.id })
  assert.ok((await reopened.manage({ action: 'folder' })).ticket)
  writeFileSync(join(two, 'manifest.json'), JSON.stringify({ ...manifest, id: 'chatgpt' }))
  assert.ok((await reopened.manage({ action: 'folder' })).error)
})

test('a failed or duplicate catalog does not hide another healthy source', async t => {
  const rows = JSON.parse(readFileSync(join(root, 'index.json'), 'utf8'))
  t.mock.method(globalThis, 'fetch', async () => Response.json([rows[0], rows[0]]))
  await assert.rejects(marketIndex(), /Duplicate plugin ID/)
  const items = await marketIndex([officialMarketSource, { id: 'local', name: 'Local', url: root }])
  assert.equal(items.length, rows.length)
  assert.ok(items.every(item => item.sourceId === 'local'))
})

test('existing account and CLI files remain dormant until installation and survive removal', async t => {
  const profile = testTempDir(t, 'cete-existing-plans-')
  const host = {
    name: 'Test', development: false, open: async () => assert.fail('No external browser'),
    seal: () => assert.fail('No write'), decrypt: () => JSON.stringify({ accounts: [{ client: 'example', name: 'User' }] }),
  }
  writeFileSync(join(profile, 'chatgpt.enc'), 'sealed')
  writeFileSync(join(profile, 'antigravity.json'), JSON.stringify({ connected: true, models: [{ slug: 'test', name: 'Test' }] }))
  const channel = new PlanChannel(profile, readFileSync(join(root, '../publisher.pem'), 'utf8'))
  const services = new PlanServices(profile, host, channel, join(import.meta.dirname, '../dist/plugin.cjs'))
  t.after(() => services.close())
  await services.restore()
  assert.deepEqual(services.states(), {})
  t.mock.method(globalThis, 'fetch', async (url: string) => new Response(readFileSync(join(root, '../channel', new URL(url).pathname.split('/').at(-1)!))))
  await channel.refresh()
  await services.setInstalled('chatgpt', true)
  await services.setInstalled('antigravity', true)
  assert.equal(services.states().chatgpt?.accounts?.[0]?.client, 'example')
  assert.equal(services.states().antigravity?.connected, true)
  await services.setInstalled('chatgpt', false)
  assert.equal(channel.get('chatgpt'), undefined)
  assert.equal(readFileSync(join(profile, 'chatgpt.enc'), 'utf8'), 'sealed')
})
