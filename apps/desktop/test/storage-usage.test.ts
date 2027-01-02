import assert from 'node:assert/strict'
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { testTempDir } from '../../../test/fixtures/cleanup.ts'
import { measureProfile } from '../src/storage/usage.ts'

test('profile totals separate categories and do not follow a link to an external project', async t => {
  const base = testTempDir(t, 'cete-storage-')
  const profile = join(base, 'profile')
  const external = join(base, 'project')
  mkdirSync(external)
  writeFileSync(join(external, 'private.txt'), 'external')
  for (const [index, dir] of ['data/history', 'data/sessions', 'data/attachments', 'data/workspaces/bots',
    'Partitions/cete-pages/Cache', 'recovery', 'Local Storage'].entries()) {
    mkdirSync(join(profile, dir), { recursive: true })
    writeFileSync(join(profile, dir, 'sample'), 'a'.repeat(index + 1))
  }
  symlinkSync(external, join(profile, 'data/workspaces/bots/link'), process.platform === 'win32' ? 'junction' : 'dir')
  assert.deepEqual(await measureProfile(profile), {
    bytes: { history: 3, attachments: 3, workspaces: 4, pages: 5, backups: 6, other: 7 }, partial: false,
  })
  assert.equal((await measureProfile(profile, 2)).partial, true)
})
