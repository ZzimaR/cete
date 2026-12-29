import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { linkSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { CeteStore, localHistory } from '../lib/test-runtime.mjs'
import { feedbackUrl, newerDesktop } from '../src/main/releases.ts'
import { testTempDir } from '../../../test/fixtures/cleanup.ts'

test('local chat imports redact, deduplicate across agents and leave sources intact', async t => {
  const home = realpathSync.native(testTempDir(t, 'cete-test-home-'))
  const store = new CeteStore(join(home, 'data'), { seedDefaults: false })
  const first = store.saveBot({ name: 'First', mode: 'agent' })
  const second = store.saveBot({ name: 'Second', mode: 'agent' })
  const roots = join(home, '.claude', 'projects', 'test')
  mkdirSync(roots, { recursive: true })
  const fixture = [
    { type: 'user', message: { role: 'user', content: 'password=long-secret-value' } },
    { type: 'assistant', message: { role: 'assistant', content: [{ type: 'thinking', text: 'hidden' },
      { type: 'tool_use', text: 'hidden' }, { type: 'text', text: 'Welcome' }] } },
    { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', text: 'hidden' }] } },
  ].map(m => JSON.stringify(m)).join('\n')
  const file = join(roots, randomUUID() + '.jsonl')
  writeFileSync(file, fixture)
  const blocked = join(home, 'unrelated.jsonl')
  writeFileSync(blocked, fixture)
  linkSync(blocked, join(roots, randomUUID() + '.jsonl'))
  const call = (opts = {}) => localHistory(store, { source: 'claude', ...opts }, new AbortController().signal, home)
  const { items } = await (await call()).json()
  assert.equal(items.length, 1)
  assert.doesNotMatch(JSON.stringify(items), /long-secret|projects/)
  const { key, time } = items[0]
  assert.equal((await call({ key: '../escape', time, targetId: first.id })).status, 400)
  const cancelled = await localHistory(store, { source: 'claude', key, time, targetId: first.id }, AbortSignal.abort(), home)
  assert.equal(cancelled.status, 400)
  const result = await (await call({ key, time, targetId: first.id })).json()
  assert.equal(result.duplicate, false)
  const retry = await (await call({ key, time, targetId: second.id })).json()
  assert.deepEqual(retry, { ...result, duplicate: true })
  const session = store.getSession(first.id, result.id)
  assert.equal(session.permission, 'read-only')
  assert.equal(session.contextMode, 'clean')
  const records = store.readAllMessages({ targetId: first.id, sessionId: result.id })
  assert.equal(records.length, 2)
  assert.doesNotMatch(JSON.stringify(records), /hidden|long-secret/)
  assert.equal(records[1].text, 'Welcome')
  assert.equal(readFileSync(file, 'utf8'), fixture)
})

test('desktop updates ignore plugins, prereleases and incompatible packages', () => {
  const releases = [
    { tag_name: 'v3.0.0', assets: [{ name: 'dsh-cete.tgz' }] },
    { tag_name: 'v2.0.0', assets: [{ name: 'Cete-mac.zip' }] },
    { tag_name: 'v1.0.9', assets: [{ name: 'Cete-win32.zip' }] },
    { tag_name: 'desktop-v1.0.10', assets: [{ name: 'Cete-setup.exe' }] },
    { tag_name: 'v5.0.0', prerelease: true, assets: [{ name: 'Cete-setup.exe' }] },
  ]
  assert.equal(newerDesktop(releases, '1.0.9', 'win32'), 'desktop-v1.0.10')
  assert.equal(newerDesktop(releases, '1.0.10', 'win32'), undefined)
  assert.equal(newerDesktop(releases, '1.0.10', 'darwin'), 'v2.0.0')
  const link = new URL(feedbackUrl('1.1.1'))
  assert.equal(link.pathname, '/ZzimaR/cete/issues/new')
  assert.deepEqual([...link.searchParams.keys()], ['body'])
  assert.ok(link.searchParams.get('body')?.includes('1.1.1'))
})
