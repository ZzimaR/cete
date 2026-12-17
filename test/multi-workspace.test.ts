import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CeteStore, normalizeAndValidateExtraCwds } from '../src/host/store.ts'
import { buildWorkspaceHint, resolveWorkingDirectory } from '../src/host/context/workspace.ts'
import { coordinateFileWrites, isPathWithinRoots } from '../src/host/execution/file-writes.ts'
import { permissionIssue } from '../src/shared/permissionIssues.ts'

test('normalizeAndValidateExtraCwds deduplicates, excludes primary, and validates paths', () => {
  const base = mkdtempSync(join(tmpdir(), 'cete-extra-cwd-'))
  try {
    const primary = join(base, 'primary')
    const extraA = join(base, 'extra-a')
    const extraB = join(base, 'extra-b')
    const res = normalizeAndValidateExtraCwds([primary, extraA, extraA, extraB, '  '], primary)
    assert.deepEqual(res, [extraA, extraB])

    assert.throws(() => normalizeAndValidateExtraCwds(['relative/path']), /absolute path/i)
    assert.throws(() => normalizeAndValidateExtraCwds([`${extraA}\nfoo`]), /control characters/i)

    const tooMany = Array.from({ length: 11 }, (_, i) => join(base, `dir-${i}`))
    assert.throws(() => normalizeAndValidateExtraCwds(tooMany), /At most 10/i)
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})

test('CeteStore persists extraCwds, lists multi-dir workspace files, and never deletes external dirs', () => {
  const root = mkdtempSync(join(tmpdir(), 'cete-multi-ws-'))
  const dataDir = join(root, 'data')
  const primaryDir = join(root, 'repo-main')
  const extraDir = join(root, 'repo-lib')
  mkdirSync(primaryDir, { recursive: true })
  mkdirSync(extraDir, { recursive: true })
  writeFileSync(join(primaryDir, 'index.ts'), 'export const a = 1\n')
  writeFileSync(join(extraDir, 'helper.ts'), 'export const b = 2\n')

  try {
    const store = new CeteStore(dataDir)
    const bot = store.saveBot({
      name: 'MultiBot',
      kind: 'bot',
      mode: 'agent',
      cwd: primaryDir,
      extraCwds: [extraDir, primaryDir],
    })
    assert.equal(bot.cwd, primaryDir)
    assert.deepEqual(bot.extraCwds, [extraDir])

    const room = store.saveBot({
      name: 'MultiRoom',
      kind: 'room',
      memberIds: [bot.id],
      cwd: primaryDir,
      extraCwds: [extraDir],
    })
    assert.deepEqual(room.extraCwds, [extraDir])

    const resolved = resolveWorkingDirectory(store, bot, room)
    assert.equal(resolved.isRoomShared, true)
    assert.equal(resolved.cwd, primaryDir)
    assert.deepEqual(resolved.extraCwds, [extraDir])

    const hint = buildWorkspaceHint(resolved.cwd, resolved.isRoomShared, resolved.extraCwds, 'workspace-write')
    assert.match(hint, /Additional authorized shared room working directory paths:/)
    assert.ok(hint.includes(extraDir))
    assert.match(hint, /workspace-write/)

    const roHint = buildWorkspaceHint(resolved.cwd, false, resolved.extraCwds, 'read-only')
    assert.match(roHint, /read-only across all configured directories/)

    const snapshot = store.listWorkspaceFiles(room.id)
    assert.equal(snapshot.workspaceDir, primaryDir)
    assert.equal(snapshot.files.some(f => f.name === 'index.ts'), true)
    assert.equal(snapshot.extraDirs?.length, 1)
    assert.equal(snapshot.extraDirs?.[0]?.workspaceDir, extraDir)
    assert.equal(snapshot.extraDirs?.[0]?.isPrimary, false)
    assert.equal(snapshot.extraDirs?.[0]?.files.some(f => f.name === 'helper.ts'), true)

    store.deleteBot(room.id, { deleteWorkspace: true })
    assert.equal(existsSync(primaryDir), true)
    assert.equal(existsSync(extraDir), true)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('coordinateFileWrites enforces multi-workspace boundaries when enabled', async () => {
  const root = mkdtempSync(join(tmpdir(), 'cete-fw-guard-'))
  const dataDir = join(root, 'data')
  const primaryDir = join(root, 'primary')
  const extraDir = join(root, 'extra')
  const outsideDir = join(root, 'outside')
  mkdirSync(dataDir, { recursive: true })
  mkdirSync(primaryDir, { recursive: true })
  mkdirSync(extraDir, { recursive: true })
  mkdirSync(outsideDir, { recursive: true })

  try {
    assert.equal(isPathWithinRoots(join(primaryDir, 'a.ts'), [primaryDir, extraDir]), true)
    assert.equal(isPathWithinRoots(join(extraDir, 'nested', 'b.ts'), [primaryDir, extraDir]), true)
    assert.equal(isPathWithinRoots(join(outsideDir, 'c.ts'), [primaryDir, extraDir]), false)
    assert.equal(isPathWithinRoots(join(primaryDir, '..', 'outside', 'c.ts'), [primaryDir, extraDir]), false)

    type Handler = (exec: { name: string; arguments: unknown; signal: AbortSignal }, next: () => Promise<string>) => Promise<string>
    let handler: Handler | undefined
    const fakeCtx = {
      on(event: string, fn: Handler) {
        if (event === 'tools/execute') handler = fn
      },
      get() { return undefined },
    }

    coordinateFileWrites(fakeCtx as never, dataDir, primaryDir, undefined, {
      allowedRoots: [primaryDir, extraDir],
      enforceRoots: true,
    })
    assert.ok(handler)

    const signal = new AbortController().signal
    const okPrimary = await handler!({ name: 'write', arguments: { file_path: 'src/ok.ts' }, signal }, async () => 'ok')
    assert.equal(okPrimary, 'ok')

    const okExtra = await handler!({ name: 'write', arguments: { file_path: join(extraDir, 'ok.ts') }, signal }, async () => 'ok')
    assert.equal(okExtra, 'ok')

    await assert.rejects(
      () => handler!({ name: 'write', arguments: { file_path: join(outsideDir, 'escape.ts') }, signal }, async () => 'ok'),
      (err: Error & { code?: string }) => {
        assert.equal(err.code, 'FS_WORKSPACE_DENIED')
        assert.equal(permissionIssue('write', err.message), 'sandbox')
        return true
      },
    )

    await assert.rejects(
      () => handler!({ name: 'edit', arguments: { file_path: '../outside/escape.ts' }, signal }, async () => 'ok'),
      (err: Error & { code?: string }) => err.code === 'FS_WORKSPACE_DENIED',
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
