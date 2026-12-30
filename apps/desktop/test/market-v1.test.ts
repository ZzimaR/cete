import assert from 'node:assert/strict'
import test from 'node:test'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import { bundle, marketDownload, marketIndex, officialMarketSource } from '../src/extensions/packages.ts'
import { ExtensionRegistry } from '../src/extensions/registry.ts'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')

test('bundle validates v1 manifest fields and rejects unsafe inputs', () => {
  const full = bundle({
    schemaVersion: 1,
    id: 'full_demo',
    name: 'Full Demo',
    version: '1.2.3',
    description: 'Exercises all v1 manifest sections.',
    author: 'Cete Team',
    homepage: 'https://example.com/full-demo',
    platforms: ['win32', 'darwin'],
    icon: { symbol: 'sparkle', color: '#0c66e4' },
    services: [],
    harnesses: [
      {
        id: 'demo_acp',
        name: 'Demo ACP',
        command: 'demo-cli',
        args: ['acp'],
        installUrl: 'https://example.com/install',
        loginHint: 'Run demo-cli login first.',
      },
    ],
    providers: [
      {
        id: 'demo_cloud',
        name: 'Demo Cloud',
        baseUrl: 'https://api.example.com/v1',
        protocol: 'openai',
        keyUrl: 'https://example.com/keys',
        models: [{ id: 'demo-1', name: 'Demo 1', contextWindow: 128_000 }],
      },
    ],
    skills: [],
    agents: [],
    commands: [
      { name: 'review', description: 'Review current diff', prompt: 'Review the latest changes carefully.' },
    ],
    themes: [
      { id: 'ocean', name: 'Ocean', colors: { canvas: ['#f5f8fc', '#0e1520'], accent: ['#0c66e4', '#579dff'] } },
    ],
  })

  assert.equal(full.schemaVersion, 1)
  assert.equal(full.author, 'Cete Team')
  assert.equal(full.homepage, 'https://example.com/full-demo')
  assert.deepEqual(full.platforms, ['win32', 'darwin'])
  assert.deepEqual(full.icon, { symbol: 'sparkle', color: '#0c66e4' })
  assert.equal(full.harnesses?.[0]?.installUrl, 'https://example.com/install')
  assert.equal(full.harnesses?.[0]?.loginHint, 'Run demo-cli login first.')
  assert.equal(full.providers?.[0]?.models[0]?.contextWindow, 128_000)
  assert.equal(full.commands?.[0]?.name, 'review')
  assert.equal(full.themes?.[0]?.id, 'ocean')

  // Reject unsupported schemaVersion
  assert.throws(() => bundle({ ...full, schemaVersion: 2 as unknown as 1 }))
  // Reject non-HTTPS homepage or installUrl
  assert.throws(() => bundle({ ...full, homepage: 'http://example.com' }))
  assert.throws(() => bundle({
    ...full,
    harnesses: [{ ...full.harnesses![0]!, installUrl: 'javascript:alert(1)' }],
  }))
  // Reject unknown icon symbol or invalid hex color
  assert.throws(() => bundle({ ...full, icon: { symbol: 'not_an_icon' } }))
  assert.throws(() => bundle({ ...full, icon: { color: 'red' } }))
  // Reject invalid theme color format
  assert.throws(() => bundle({ ...full, themes: [{ id: 'bad', name: 'Bad', colors: { canvas: ['rgb(0,0,0)', '#111'] } }] }))
  // Reject invalid command name (uppercase / slash)
  assert.throws(() => bundle({ ...full, commands: [{ name: '/Review', description: 'x', prompt: 'y' }] }))
})

test('multi-source local market scans folders, verifies checksums, and persists sources in ExtensionRegistry', async t => {
  const root = mkdtempSync(join(tmpdir(), 'cete-market-v1-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const profileDir = join(root, 'profile')
  const localMarketDir = join(root, 'my-market')
  const pluginDir = join(localMarketDir, 'quick_cmd')
  mkdirSync(pluginDir, { recursive: true })

  const manifestObj = {
    schemaVersion: 1,
    id: 'quick_cmd',
    name: 'Quick Commands',
    version: '1.0.0',
    description: 'Provides a quick /summarize slash command.',
    author: 'Local Author',
    icon: { symbol: 'bolt', color: '#1f845a' },
    services: [],
    skills: [],
    agents: [],
    commands: [{ name: 'summarize', description: 'Summarize the thread', prompt: 'Summarize key points concisely.' }],
  }
  const manifestPath = join(pluginDir, 'manifest.json')
  writeFileSync(manifestPath, JSON.stringify(manifestObj, null, 2), 'utf8')

  // 1. Auto-scan local directory without index.json
  const scanned = await marketIndex([{ id: 'local_dev', name: 'Local Dev', url: localMarketDir }])
  assert.equal(scanned.length, 1)
  assert.equal(scanned[0]?.id, 'quick_cmd')
  assert.equal(scanned[0]?.local, true)
  assert.equal(scanned[0]?.sourceId, 'local_dev')

  const downloaded = await marketDownload(scanned[0]!)
  assert.equal(downloaded.commands?.[0]?.name, 'summarize')

  // Reject tampered checksum
  await assert.rejects(() => marketDownload({ ...scanned[0]!, sha256: '0'.repeat(64) }))

  // 2. ExtensionRegistry folder-source + install + persistence + remove-source
  const host = {
    choose: async () => localMarketDir,
    share: async () => {},
    seal: (text: string) => Buffer.from(text, 'utf8').toString('base64'),
    open: (text: string) => Buffer.from(text, 'base64').toString('utf8'),
    update: () => {},
  }
  const registry = new ExtensionRegistry(profileDir, host)
  const added = await registry.manage({ action: 'folder-source' })
  assert.equal(added.error, undefined)
  assert.equal(added.sources?.length, 2)
  assert.equal(added.sources?.[0]?.id, officialMarketSource.id)
  const customSource = added.sources?.[1]!
  assert.equal(customSource.url, localMarketDir)
  assert.ok(added.market?.some(item => item.id === 'quick_cmd' && item.sourceId === customSource.id))

  // Preview and install from local market source
  const preview = await registry.manage({ action: 'download', id: 'quick_cmd', sourceId: customSource.id })
  assert.equal(preview.error, undefined)
  assert.equal(preview.preview?.id, 'quick_cmd')
  assert.ok(preview.ticket)

  const installed = await registry.manage({ action: 'install', ticket: preview.ticket! })
  assert.equal(installed.error, undefined)
  assert.equal(installed.plugins.length, 1)
  assert.equal(installed.plugins[0]?.commands?.[0]?.name, 'summarize')

  // Reload from disk to verify sources + v1 plugin persisted cleanly
  const reloaded = new ExtensionRegistry(profileDir, host)
  const listed = await reloaded.manage({ action: 'list' })
  assert.equal(listed.sources?.length, 2)
  assert.equal(listed.plugins[0]?.id, 'quick_cmd')
  assert.equal(listed.plugins[0]?.icon?.symbol, 'bolt')

  // Remove custom source
  const removed = await reloaded.manage({ action: 'remove-source', id: customSource.id })
  assert.equal(removed.sources?.length, 1)
  assert.equal(removed.sources?.[0]?.id, officialMarketSource.id)
})

test('official market/index.json matches every manifest in market/', () => {
  const indexPath = join(repoRoot, 'market', 'index.json')
  const rows = JSON.parse(readFileSync(indexPath, 'utf8')) as Array<{ id: string; version: string; sha256: string }>
  assert.ok(rows.length >= 4)
  for (const row of rows) {
    const raw = readFileSync(join(repoRoot, 'market', row.id, 'manifest.json'))
    const sha = createHash('sha256').update(raw).digest('hex')
    assert.equal(sha, row.sha256, `SHA-256 mismatch for market/${row.id}/manifest.json`)
    const parsed = bundle(JSON.parse(raw.toString('utf8')))
    assert.equal(parsed.id, row.id)
    assert.equal(parsed.version, row.version)
  }
})
