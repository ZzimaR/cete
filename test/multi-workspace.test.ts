import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync, symlinkSync, realpathSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'
import { CeteStore, normalizeAndValidateExtraCwds } from '../src/host/store.ts'
import { buildWorkspaceHint, resolveWorkingDirectory } from '../src/host/context/workspace.ts'
import { coordinateFileWrites, isPathWithinRoots } from '../src/host/execution/file-writes.ts'
import { registerAdditionalWritableRoots, supportsWritableRootRegistration } from '../src/host/turns/permissions.ts'
import { permissionIssue } from '../src/shared/permissionIssues.ts'

test('normalizeAndValidateExtraCwds deduplicates, excludes primary, and rejects invalid types', () => {
  const base = mkdtempSync(join(tmpdir(), 'cete-extra-cwd-'))
  try {
    const primary = join(base, 'primary')
    const extraA = join(base, 'extra-a')
    const extraB = join(base, 'extra-b')
    const res = normalizeAndValidateExtraCwds([primary, extraA, extraA, extraB, '  '], primary)
    assert.deepEqual(res, [extraA, extraB])

    assert.deepEqual(normalizeAndValidateExtraCwds(undefined, primary), [])
    assert.deepEqual(normalizeAndValidateExtraCwds([], primary), [])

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

test('CeteStore persists extraCwds, rejects invalid overwrite, reports dir statuses, and never deletes external dirs', () => {
  const root = mkdtempSync(join(tmpdir(), 'cete-multi-ws-'))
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

    // Permission hints across all modes
    const nativeHint = buildWorkspaceHint(resolved.cwd, true, [extraDir], 'workspace-write', true)
    assert.match(nativeHint, /registered as DSH writable roots/)
    const fallbackHint = buildWorkspaceHint(resolved.cwd, true, [extraDir], 'workspace-write', false)
    assert.match(fallbackHint, /did not expose native multi-root sandbox registration/)
    const autoHint = buildWorkspaceHint(resolved.cwd, false, [extraDir], 'auto', true)
    assert.match(autoHint, /DSH auto-review mode/)
    const roHint = buildWorkspaceHint(resolved.cwd, false, [extraDir], 'read-only', false)
    assert.match(roHint, /DSH read-only sandbox/)
    const fullHint = buildWorkspaceHint(resolved.cwd, false, [extraDir], 'danger-full-access', true)
    assert.match(fullHint, /full access enabled/)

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

test('registerAdditionalWritableRoots registers canonical dirs, skips invalid paths, and disposes cleanly', () => {
  const root = mkdtempSync(join(tmpdir(), 'cete-sandbox-reg-'))
  const realDir = join(root, 'real-extra')
  const symlinkDir = join(root, 'link-extra')
  const missingDir = join(root, 'missing')
  const filePath = join(root, 'file.txt')
  mkdirSync(realDir, { recursive: true })
  symlinkSync(realDir, symlinkDir)
  writeFileSync(filePath, 'hi')

  try {
    const active = new Set<string>()
    const fakeSession = { id: 'sess-1' } as never
    const ctxWithPolicy = {
      get(key: string) {
        if (key !== 'sandboxPolicy') return undefined
        return {
          registerWritableRoot(session: unknown, directory: string) {
            assert.equal(session, fakeSession)
            active.add(directory)
            return () => { active.delete(directory) }
          },
        }
      },
    }

    assert.equal(supportsWritableRootRegistration(ctxWithPolicy as never), true)
    const reg = registerAdditionalWritableRoots(
      ctxWithPolicy as never,
      fakeSession,
      [symlinkDir, realDir, missingDir, filePath],
    )
    assert.equal(reg.supported, true)
    assert.deepEqual(reg.registered, [realpathSync(realDir)])
    assert.deepEqual(reg.skipped, [
      { dir: missingDir, reason: 'missing' },
      { dir: filePath, reason: 'not_dir' },
    ])
    assert.equal(active.size, 1)
    assert.equal(active.has(realpathSync(realDir)), true)

    reg.dispose()
    assert.equal(active.size, 0)
    // Idempotent second dispose
    reg.dispose()
    assert.equal(active.size, 0)

    const ctxWithoutPolicy = { get() { return undefined } }
    assert.equal(supportsWritableRootRegistration(ctxWithoutPolicy as never), false)
    const unsupported = registerAdditionalWritableRoots(ctxWithoutPolicy as never, fakeSession, [realDir])
    assert.equal(unsupported.supported, false)
    assert.deepEqual(unsupported.registered, [])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('coordinateFileWrites uses DSH fs.processPath and handles ..-prefixed names, ~/, symlinks, dangling links, and apply_patch', async () => {
  const root = mkdtempSync(join(tmpdir(), 'cete-fw-guard-'))
  const dataDir = join(root, 'data')
  const primaryDir = join(root, 'primary')
  const extraDir = join(root, 'extra')
  const outsideDir = join(root, 'outside')
  mkdirSync(dataDir, { recursive: true })
  mkdirSync(primaryDir, { recursive: true })
  mkdirSync(extraDir, { recursive: true })
  mkdirSync(outsideDir, { recursive: true })

  // Create symlinks: valid inside, valid outside, dangling outside, and loop
  const linkToExtra = join(primaryDir, 'link-inside')
  const linkToOutside = join(primaryDir, 'link-outside')
  const danglingOutside = join(primaryDir, 'dangling-outside')
  const loopA = join(primaryDir, 'loop-a')
  const loopB = join(primaryDir, 'loop-b')
  symlinkSync(extraDir, linkToExtra)
  symlinkSync(outsideDir, linkToOutside)
  symlinkSync(join(outsideDir, 'never-created.txt'), danglingOutside)
  symlinkSync(loopB, loopA)
  symlinkSync(loopA, loopB)

  try {
    // Dot-dot prefixed filenames inside root must be allowed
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

    type Handler = (exec: { name: string; arguments: unknown; signal: AbortSignal }, next: () => Promise<string>) => Promise<string>
    let handler: Handler | undefined

    // Simulate real DSH FileSystem returning { targetKey, displayPath } and processPath(target)
    const fakeFs = {
      async resolve(rawPath: string, opts: { cwd: string }) {
        const expanded = rawPath === '~'
          ? homedir()
          : (rawPath.startsWith('~/') || rawPath.startsWith('~\\') ? join(homedir(), rawPath.slice(2)) : rawPath)
        const abs = isAbsolute(expanded) ? resolve(expanded) : resolve(opts.cwd, expanded)
        return { targetKey: `file:${abs}`, displayPath: rawPath }
      },
      processPath(target: { targetKey: string }) {
        return target.targetKey.replace(/^file:/, '')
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
      enforceRoots: true,
    })
    assert.ok(handler)

    const signal = new AbortController().signal

    // Allowed writes: primary, extra, ..cache, symlink inside extra
    assert.equal(await handler!({ name: 'write', arguments: { file_path: 'src/ok.ts' }, signal }, async () => 'ok'), 'ok')
    assert.equal(await handler!({ name: 'write', arguments: { file_path: '..cache/test.txt' }, signal }, async () => 'ok'), 'ok')
    assert.equal(await handler!({ name: 'write', arguments: { file_path: join(extraDir, 'ok.ts') }, signal }, async () => 'ok'), 'ok')
    assert.equal(await handler!({ name: 'write', arguments: { file_path: join(linkToExtra, 'ok.ts') }, signal }, async () => 'ok'), 'ok')

    // Rejected: ~/... outside workspace (resolved via DSH fs.processPath!)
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

    // Rejected: apply_patch moving a file outside configured roots
    const patchOutside = [
      '*** Begin Patch',
      '*** Update File: src/ok.ts',
      `*** Move to: ${join(outsideDir, 'moved.ts')}`,
      '@@',
      '-old',
      '+new',
      '*** End Patch',
    ].join('\n')
    await assert.rejects(
      () => handler!({ name: 'apply_patch', arguments: { input: patchOutside }, signal }, async () => 'ok'),
      (err: Error & { code?: string }) => err.code === 'FS_WORKSPACE_DENIED',
    )

    // Allowed: apply_patch moving a file from primary to extraDir
    const patchToExtra = [
      '*** Begin Patch',
      '*** Update File: src/ok.ts',
      `*** Move to: ${join(extraDir, 'moved.ts')}`,
      '@@',
      '-old',
      '+new',
      '*** End Patch',
    ].join('\n')
    assert.equal(await handler!({ name: 'apply_patch', arguments: { input: patchToExtra }, signal }, async () => 'patched'), 'patched')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
