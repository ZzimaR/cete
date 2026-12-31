import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync, renameSync, unlinkSync, symlinkSync, realpathSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { CeteStore, normalizeAndValidateExtraCwds } from '../packages/core/src/store.ts'
import { resolveWorkingDirectory } from '../packages/core/src/context/workspace.ts'
import { matchingRoot } from '../packages/core/src/workspace-paths.ts'
import { coordinateFileWrites } from '../packages/core/src/execution/file-writes.ts'
import { permissionIssue } from '../packages/contracts/src/permissionIssues.ts'

// Windows needs an explicit directory type and may deny symlinks without
// Developer Mode. Junctions still exercise real NTFS redirection, loops and
// dangling targets. Keep native symlinks wherever the OS allows them.
function createTestLink(target: string, path: string, type: 'dir' | 'file' = 'dir') {
  try {
    symlinkSync(target, path, type)
  } catch (error) {
    if (process.platform !== 'win32' || (error as NodeJS.ErrnoException).code !== 'EPERM') throw error
    symlinkSync(target, path, 'junction')
  }
}

type Handler = (exec: object, next: () => Promise<string>) => Promise<string>

function physicalTempDir(prefix: string): string {
  return mkdtempSync(join(realpathSync.native(tmpdir()), prefix))
}

test('normalizeAndValidateExtraCwds deduplicates, excludes primary, rejects invalid types and symlinks', () => {
  const base = physicalTempDir('cete-extra-cwd-')
  try {
    const primary = join(base, 'primary')
    const extraA = join(base, 'extra-a')
    const extraB = join(base, 'extra-b')
    const linkToA = join(base, 'link-to-a')
    mkdirSync(primary, { recursive: true })
    mkdirSync(extraA, { recursive: true })
    mkdirSync(extraB, { recursive: true })
    createTestLink(extraA, linkToA)

    const res = normalizeAndValidateExtraCwds([primary, extraA, extraA, extraB, '  '], primary)
    assert.deepEqual(res, [extraA, extraB])

    assert.deepEqual(normalizeAndValidateExtraCwds(undefined, primary), [])
    assert.deepEqual(normalizeAndValidateExtraCwds([], primary), [])

    // Symlinked extra directory must be rejected at save time with physical path hint
    assert.throws(() => normalizeAndValidateExtraCwds([linkToA], primary), /symlink/i)

    // Invalid types must throw instead of silently returning []
    assert.throws(() => normalizeAndValidateExtraCwds(extraA, primary), /must be an array/i)
    assert.throws(() => normalizeAndValidateExtraCwds({ path: extraA }, primary), /must be an array/i)
    assert.throws(() => normalizeAndValidateExtraCwds([123], primary), /must be a string/i)
    assert.throws(() => normalizeAndValidateExtraCwds([null], primary), /must be a string/i)

    assert.throws(() => normalizeAndValidateExtraCwds(['relative/path']), /absolute path/i)
    assert.throws(() => normalizeAndValidateExtraCwds([`${extraA}\nfoo`]), /control characters/i)

    const tooMany = Array.from({ length: 11 }, (_, i) => join(base, `dir-${i}`))
    assert.throws(() => normalizeAndValidateExtraCwds(tooMany), /At most 10/i)
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})

test('CeteStore persists extraCwds, distinguishes uncreated managed dir, reports dir statuses, and never deletes external dirs', () => {
  const root = physicalTempDir('cete-multi-ws-')
  const dataDir = join(root, 'data')
  const primaryDir = join(root, 'repo-main')
  const extraDir = join(root, 'repo-lib')
  const botPrivateDir = join(root, 'bot-private')
  const missingDir = join(root, 'does-not-exist')
  const fileAsDir = join(root, 'not-a-folder.txt')
  mkdirSync(primaryDir, { recursive: true })
  mkdirSync(extraDir, { recursive: true })
  mkdirSync(botPrivateDir, { recursive: true })
  writeFileSync(join(primaryDir, 'index.ts'), 'export const a = 1\n')
  writeFileSync(join(extraDir, 'helper.ts'), 'export const b = 2\n')
  writeFileSync(fileAsDir, 'hello\n')

  try {
    const store = new CeteStore(dataDir)
    const bot = store.saveBot({
      name: 'MultiBot',
      kind: 'bot',
      mode: 'agent',
      cwd: botPrivateDir,
      extraCwds: [extraDir],
    })
    assert.equal(bot.cwd, botPrivateDir)
    assert.deepEqual(bot.extraCwds, [extraDir])

    // Newly created room with managed directory (not yet created on disk)
    const managedRoom = store.saveBot({
      name: 'FreshManagedRoom',
      kind: 'room',
      memberIds: [bot.id],
    })
    const managedSnap = store.listWorkspaceFiles(managedRoom.id)
    assert.equal(managedSnap.isCustomCwd, false)
    assert.equal(managedSnap.exists, false)
    assert.equal(managedSnap.status, 'missing')

    // Passing invalid extraCwds throws and preserves existing config
    assert.throws(
      () => store.saveBot({ id: bot.id, name: bot.name, extraCwds: extraDir as unknown as string[] }),
      /must be an array/i,
    )
    assert.deepEqual(store.requireBot(bot.id).extraCwds, [extraDir])

    // Passing undefined preserves existing extraCwds
    store.saveBot({ id: bot.id, name: bot.name, description: 'updated' })
    assert.deepEqual(store.requireBot(bot.id).extraCwds, [extraDir])

    // Room extraCwds overrides bot private directories
    const room = store.saveBot({
      name: 'MultiRoom',
      kind: 'room',
      memberIds: [bot.id],
      cwd: primaryDir,
      extraCwds: [extraDir, missingDir, fileAsDir],
    })
    assert.deepEqual(room.extraCwds, [extraDir, missingDir, fileAsDir])

    const resolved = resolveWorkingDirectory(store, bot, room)
    assert.equal(resolved.isRoomShared, true)
    assert.equal(resolved.cwd, primaryDir)
    assert.deepEqual(resolved.extraCwds, [extraDir, missingDir, fileAsDir])
    assert.ok(!resolved.extraCwds.includes(botPrivateDir))

    // Directory status reporting: ok / missing / not_dir
    const snapshot = store.listWorkspaceFiles(room.id)
    assert.equal(snapshot.workspaceDir, primaryDir)
    assert.equal(snapshot.status, 'ok')
    assert.equal(snapshot.files.some(f => f.name === 'index.ts'), true)
    assert.equal(snapshot.extraDirs?.length, 3)
    assert.equal(snapshot.extraDirs?.[0]?.status, 'ok')
    assert.equal(snapshot.extraDirs?.[0]?.files.some(f => f.name === 'helper.ts'), true)
    assert.equal(snapshot.extraDirs?.[1]?.status, 'missing')
    assert.equal(snapshot.extraDirs?.[1]?.exists, false)
    assert.equal(snapshot.extraDirs?.[2]?.status, 'not_dir')
    assert.equal(snapshot.extraDirs?.[2]?.exists, true)

    // An additional folder can be browsed too. Any other folder stays closed.
    mkdirSync(join(extraDir, 'nested'))
    writeFileSync(join(extraDir, 'nested', 'deep.ts'), 'export {}')
    const list = (dir: string, subpath?: string) => store.listWorkspaceFiles(room.id, false, undefined, subpath, dir)
    assert.deepEqual(list(extraDir, 'nested').files.map(f => f.name), ['deep.ts'])
    assert.equal(list(extraDir).files.some(f => f.name === 'helper.ts'), true)
    for (const [dir, subpath] of [[root], [dirname(extraDir)], [join(extraDir, 'nested')], [extraDir, '..'], [extraDir, 'nested/../..']] as const) {
      const refused = list(dir, subpath)
      assert.deepEqual([refused.status, refused.files.length], ['unreadable', 0])
    }

    // A full drawer says what it leaves out, and must not prevent a chat link to a source file.
    assert.equal(store.listWorkspaceFiles(room.id).omitted, undefined)
    for (let i = 0; i < 2000; i++) mkdirSync(join(primaryDir, 'folder-' + i))
    const full = store.listWorkspaceFiles(room.id)
    assert.equal(full.files.length, 2000)
    assert.ok(full.omitted! > 0)
    assert.equal(full.files.some(f => f.name === 'index.ts'), false)
    const preview = store.listWorkspaceFiles(room.id, true)
    assert.equal(preview.files.some(f => f.name === 'index.ts'), true)
    assert.equal(preview.extraDirs, undefined)

    // Explicit empty array clears extraCwds
    store.saveBot({ id: bot.id, name: bot.name, extraCwds: [] })
    assert.equal(store.requireBot(bot.id).extraCwds, undefined)

    store.deleteBot(room.id, { deleteWorkspace: true })
    assert.equal(existsSync(primaryDir), true)
    assert.equal(existsSync(extraDir), true)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('coordinateFileWrites preserves trailing spaces and ..-prefixed names and refuses ~/, outside links and dangling links', async () => {
  const root = physicalTempDir('cete-fw-guard-')
  const dataDir = join(root, 'data')
  const primaryDir = join(root, 'primary')
  const extraDir = join(root, 'extra')
  const outsideDir = join(root, 'outside')
  mkdirSync(dataDir, { recursive: true })
  mkdirSync(primaryDir, { recursive: true })
  mkdirSync(extraDir, { recursive: true })
  mkdirSync(outsideDir, { recursive: true })

  try {
    // Create symlinks: valid inside, valid outside, dangling outside, and loop
    const linkToExtra = join(primaryDir, 'link-inside')
    const linkToOutside = join(primaryDir, 'link-outside')
    const danglingOutside = join(primaryDir, 'dangling-outside')
    const loopA = join(primaryDir, 'loop-a')
    const loopB = join(primaryDir, 'loop-b')
    createTestLink(extraDir, linkToExtra)
    createTestLink(outsideDir, linkToOutside)
    createTestLink(join(outsideDir, 'never-created.txt'), danglingOutside, 'file')
    createTestLink(loopB, loopA)
    createTestLink(loopA, loopB)

    // Dot-dot prefixed filenames inside root must be allowed
    const isPathWithinRoots = (path: string, roots: string[]) => matchingRoot(path, roots) !== undefined
    assert.equal(matchingRoot(join(primaryDir, 'src', 'file'), [primaryDir, join(primaryDir, 'src')]), join(primaryDir, 'src'))
    assert.equal(isPathWithinRoots(join(primaryDir, '..cache', 'test.txt'), [primaryDir, extraDir]), true)
    assert.equal(isPathWithinRoots(join(primaryDir, '..config'), [primaryDir, extraDir]), true)
    assert.equal(isPathWithinRoots(join(primaryDir, '..backup.json'), [primaryDir, extraDir]), true)
    // Actual traversal and outside paths must be rejected
    assert.equal(isPathWithinRoots(join(primaryDir, '..'), [primaryDir, extraDir]), false)
    assert.equal(isPathWithinRoots(join(primaryDir, '..', 'outside', 'c.ts'), [primaryDir, extraDir]), false)
    assert.equal(isPathWithinRoots(join(outsideDir, 'c.ts'), [primaryDir, extraDir]), false)
    // Symlink checks
    assert.equal(isPathWithinRoots(join(linkToExtra, 'ok.ts'), [primaryDir, extraDir]), true)
    assert.equal(isPathWithinRoots(join(linkToOutside, 'bad.ts'), [primaryDir, extraDir]), false)
    assert.equal(isPathWithinRoots(danglingOutside, [primaryDir, extraDir]), false)
    assert.equal(isPathWithinRoots(loopA, [primaryDir, extraDir]), false)

    let handler: Handler | undefined
    const seenResolvedInputs: string[] = []

    const fakeFs = {
      resolve(rawPath: string) {
        seenResolvedInputs.push(rawPath)
        const expanded = rawPath === '~'
          ? homedir()
          : (rawPath.startsWith('~/') || rawPath.startsWith('~\\') ? join(homedir(), rawPath.slice(2)) : rawPath)
        const abs = isAbsolute(expanded) ? resolve(expanded) : resolve(primaryDir, expanded)
        return { targetKey: `file:${abs}`, displayPath: abs }
      },
    }

    const fakeCtx = {
      on(event: string, fn: Handler) {
        if (event === 'tools/execute') handler = fn
      },
      get(key: string) {
        if (key === 'fs') return fakeFs
        return undefined
      },
    }

    coordinateFileWrites(fakeCtx as never, dataDir, primaryDir, undefined, {
      allowedRoots: [primaryDir, extraDir],
    })
    assert.ok(handler)

    const signal = new AbortController().signal

    // Allowed writes: primary, extra, ..cache, symlink inside extra, and trailing-space filename
    assert.equal(await handler!({ name: 'write', arguments: { file_path: 'src/ok.ts' }, signal }, async () => 'ok'), 'ok')
    assert.equal(await handler!({ name: 'write', arguments: { file_path: 'normal ' }, signal }, async () => 'ok'), 'ok')
    assert.equal(seenResolvedInputs.at(-1), 'normal ')
    assert.equal(await handler!({ name: 'write', arguments: { file_path: '..cache/test.txt' }, signal }, async () => 'ok'), 'ok')
    assert.equal(await handler!({ name: 'write', arguments: { file_path: join(extraDir, 'ok.ts') }, signal }, async () => 'ok'), 'ok')
    assert.equal(await handler!({ name: 'write', arguments: { file_path: join(linkToExtra, 'ok.ts') }, signal }, async () => 'ok'), 'ok')

    // Rejected: ~/... outside workspace 
    await assert.rejects(
      () => handler!({ name: 'write', arguments: { file_path: '~/outside-cete-test.txt' }, signal }, async () => 'ok'),
      (err: Error & { code?: string }) => {
        assert.equal(err.code, 'FS_WORKSPACE_DENIED')
        assert.equal(permissionIssue('write', err.message), 'sandbox')
        return true
      },
    )

    // Rejected: dangling symlink pointing outside workspace
    await assert.rejects(
      () => handler!({ name: 'write', arguments: { file_path: danglingOutside }, signal }, async () => 'ok'),
      (err: Error & { code?: string }) => err.code === 'FS_WORKSPACE_DENIED',
    )

  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('A stale directory stays editable without exposing its target or blocking other workspaces', async t => {
  const root = physicalTempDir('cete-stale-root-')
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const store = new CeteStore(join(root, 'data'))
  const primary = join(root, 'main')
  const stale = join(root, 'library')
  const valid = join(root, 'docs')
  const outside = join(root, 'other')
  for (const dir of [primary, stale, valid, outside]) mkdirSync(dir)
  writeFileSync(join(outside, 'private.txt'), 'hidden')
  writeFileSync(join(valid, 'guide.md'), 'visible')
  const bot = store.saveBot({ name: 'Agent', mode: 'agent', cwd: primary, extraCwds: [stale, valid] })
  renameSync(stale, join(root, 'old'))
  createTestLink(outside, stale, 'dir')

  // Both partial updates and the full editor payload retain unchanged paths.
  store.saveBot({ id: bot.id, name: 'Renamed' })
  const edited = store.saveBot({ id: bot.id, name: 'Edited', extraCwds: [stale, valid] })
  assert.throws(() => store.saveBot({ name: 'New', extraCwds: [stale] }), /symlink/i)
  assert.throws(() => normalizeAndValidateExtraCwds([join(stale, 'new')]), /symlink/i)
  const snapshot = store.listWorkspaceFiles(bot.id)
  assert.equal(snapshot.status, 'ok')
  assert.equal(snapshot.extraDirs?.[0]?.status, 'symlink')
  assert.deepEqual(snapshot.extraDirs?.[0]?.files, [])
  assert.equal(snapshot.extraDirs?.[1]?.files[0]?.name, 'guide.md')

  const workspace = resolveWorkingDirectory(store, edited)
  assert.deepEqual(workspace.extraCwds, [stale, valid])
  let rule: Handler
  coordinateFileWrites({ on: (_: string, fn: Handler) => { rule = fn }, get() {} } as never, root, primary, undefined,
    { allowedRoots: [workspace.cwd, ...workspace.extraCwds] })
  const write = (dir: string) => rule({ name: 'write', arguments: { file_path: join(dir, 'new.md') }, signal: new AbortController().signal }, async () => 'ok')
  await assert.rejects(write(stale), { code: 'FS_WORKSPACE_DENIED' })
  await assert.rejects(write(outside), { code: 'FS_WORKSPACE_DENIED' })
  assert.equal(await write(valid), 'ok')
  store.saveBot({ id: bot.id, name: edited.name, extraCwds: [valid] })
  assert.throws(() => store.saveBot({ id: bot.id, name: edited.name, extraCwds: [stale, valid] }), /symlink/i)
})

test('Replacing an additional directory mid-turn never transfers the original grant', async t => {
  const root = physicalTempDir('cete-pinned-root-')
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const main = join(root, 'main')
  const extra = join(root, 'extra')
  const other = join(root, 'other')
  for (const dir of [main, extra, other]) mkdirSync(dir)

  for (const withResolver of [false, true]) {
    let handler: Handler
    const ctx = {
      on(_: string, fn: typeof handler) { handler = fn },
      get(key: string) {
        if (key !== 'fs' || !withResolver) return
        return {
          resolve(path: string) {
            const physical = join(realpathSync.native(dirname(path)), basename(path))
            return { targetKey: physical, displayPath: physical }
          },
        }
      },
    }
    coordinateFileWrites(ctx as never, root, main, undefined, { allowedRoots: [main, extra] })
    const write = (dir: string) => handler({
      name: 'write', arguments: { file_path: join(dir, 'file') }, signal: new AbortController().signal,
    }, async () => 'ok')
    assert.equal(await write(extra), 'ok')
    renameSync(extra, join(root, 'original'))
    createTestLink(other, extra, 'dir')
    await assert.rejects(write(extra), { code: 'FS_WORKSPACE_DENIED' })
    await assert.rejects(write(other), { code: 'FS_WORKSPACE_DENIED' })
    assert.equal(await write(main), 'ok')
    unlinkSync(extra)
    renameSync(join(root, 'original'), extra)
  }
})
