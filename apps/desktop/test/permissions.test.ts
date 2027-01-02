import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { CeteStore } from '../lib/test-runtime.mjs'
import { testTempDir } from '../../../test/fixtures/cleanup.ts'
import { workspaceTools, type Approve } from '../src/runtime/files.ts'
import { workspaceScope, type FolderGrants } from '../src/runtime/workspace.ts'
import { reviewWorkspace } from '../src/runtime/workspace-review.ts'
import { changePreview, partialChange } from '../src/runtime/review.ts'

function folders(t: TestContext) {
  const dir = realpathSync.native(testTempDir(t, 'cete-folders-'))
  const [app, docs, privateDir, profile] = ['app', 'docs', 'app/private', 'profile'].map(name => {
    const path = join(dir, name)
    mkdirSync(path, { recursive: true })
    return path
  })
  const access = { role: 'Moby', extraCwds: [docs!, privateDir!], writeCwds: [app!] }
  const call = (approve: Approve, grants: FolderGrants = access) => {
    const tools = workspaceTools(workspaceScope(app!, profile, grants), approve, () => true)
    return (name: string, file_path: string, content = 'updated') => tools.find(tool => tool.name === name)!.execute(
      { file_path, content }, { name, callId: 'one', arguments: {}, signal: new AbortController().signal, agent: { id: 'test' } })
  }
  return { dir, app: app!, docs: docs!, privateDir: privateDir!, profile: profile!, access, call }
}

test('Folder grants survive reload and promotion, expire on removal, and reject unconfigured paths', t => {
  const { app, docs, privateDir, profile } = folders(t)
  const store = new CeteStore(profile, { seedDefaults: false })
  const bot = store.saveBot({ name: 'Moby', mode: 'agent', cwd: app, extraCwds: [docs], workspaceWriteCwds: [docs] })
  assert.deepEqual(new CeteStore(profile, { seedDefaults: false }).listPublicBots()[0]?.workspaceWriteCwds, [docs])
  const update = { id: bot.id, name: bot.name, mode: bot.mode }
  assert.throws(() => store.saveBot({ ...update, workspaceWriteCwds: [privateDir] }), { code: 'CETE_INVALID_ARGS' })
  assert.deepEqual(store.saveBot({ ...update, cwd: docs, extraCwds: [app] }).workspaceWriteCwds, [docs])
  assert.deepEqual(store.saveBot({ ...update, cwd: app, extraCwds: [] }).workspaceWriteCwds, [])
  assert.deepEqual(store.saveBot({ ...update, extraCwds: [docs] }).workspaceWriteCwds, [])
})

test('A nested read-only folder wins over its parent; a revoked approval cannot commit', async t => {
  const { app, docs, privateDir, profile, access, call } = folders(t)
  const related = join(docs, 'notes.md')
  writeFileSync(related, 'reference')
  let count = 0
  let current = true
  const run = call(async request => {
    count++
    assert.equal(request.kind, 'edit')
    assert.equal(request.hostSessionId, 'test')
    assert.equal(request.callId, 'one')
    assert.equal(request.path, join(app, 'index.ts'))
    assert.match(request.detail, /- original\n\+ updated/)
    current = false
    return true
  }, { ...access, current: () => current })
  assert.equal(await run('read', related), '1\treference')
  await assert.rejects(run('read', relative(app, related)))
  await assert.rejects(run('write', related), /This folder is read-only/)
  await assert.rejects(run('write', join(privateDir, 'secret.txt')), /This folder is read-only/)
  await assert.rejects(run('write', 'private/file.md'), /This folder is read-only/)
  await assert.rejects(run('write', join(profile, 'settings.json')))
  assert.equal(count, 0)
  writeFileSync(join(app, 'index.ts'), 'original')
  await assert.rejects(run('write', 'index.ts'), /workspace permissions changed/)
  assert.equal(readFileSync(join(app, 'index.ts'), 'utf8'), 'original')
  assert.equal(count, 1)
})

test('Profile roots, protected files and linked roots are denied, including links created after selection', async t => {
  const { dir, app, docs, profile, call } = folders(t)
  const link = join(dir, 'linked')
  symlinkSync(docs, link, 'junction')
  assert.throws(() => workspaceScope(link))
  assert.throws(() => workspaceScope(app, profile, { extraCwds: [link], writeCwds: [] }))
  assert.throws(() => workspaceScope(app, profile, { extraCwds: [profile], writeCwds: [] }))
  const run = call(async () => assert.fail('must never prompt'))
  symlinkSync(profile, join(app, 'sub'), 'junction')
  for (const path of ['.env.local', '.git/HEAD', 'sub/config', '.ssh/config', '../outside']) {
    await assert.rejects(run('write', path))
  }
})

test('Approval previews focus on the changed lines and bound large redacted edits', () => {
  const before = 'keep\n'.repeat(5000)
  const diff = changePreview(before + 'before', before + 'after')
  assert.match(diff, /5001/)
  assert.match(diff, /- before\n\+ after/)
  assert.doesNotMatch(diff, /keep/)
  // The panel reads this text back into line numbers, see panel-parts.test.ts.
  const lines = Array.from({ length: 12 }, (_, i) => 'line ' + (i + 1))
  assert.equal(changePreview(lines.join('\n') + '\n', lines.toSpliced(9, 1).toSpliced(1, 1, 'two', 'and a half').join('\n') + '\n'),
    '@@ L2 · −1 / +2 · 87 → 87 B @@\n- line 2\n+ two\n+ and a half\n@@ L10 · −1 / +0 · 87 → 87 B @@\n- line 10')
  const split = changePreview('a\n' + before + 'b', 'c\n' + before + 'd')
  assert.equal(split.match(/@@ L/g)?.length, 2)
  assert.match(split, /L5002/)
  assert.doesNotMatch(split, /keep/)
  const huge = changePreview('', 'sk-' + 'a'.repeat(36) + '\n' + 'more'.repeat(5000))
  assert.ok(huge.length < 2200)
  assert.ok(huge.includes(partialChange))
  assert.doesNotMatch(huge, /\p{Script=Han}/u, 'the marker reads the same in every language')
  assert.ok(!changePreview('', 'a\n⋯⋯⋯\nb').includes(partialChange), 'file content cannot imitate the marker')
  assert.doesNotMatch(huge, /a{36}/)
})

test('git_diff reads one local tracked text file and denies ignored or outside targets', async t => {
  const { app, docs, call, profile } = folders(t)
  const git = process.platform === 'win32' ? join(process.env.ProgramFiles!, 'Git', 'cmd', 'git.exe') : '/usr/bin/git'
  if (!existsSync(git)) return t.skip('No local Git installation')
  const run = (...args: string[]) => execFileSync(git, args, {
    cwd: app, encoding: 'utf8', windowsHide: true,
    env: { SystemRoot: process.env.SystemRoot, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null' },
  })
  run('init', '-q')
  const path = join(app, 'note.txt')
  writeFileSync(path, 'initial')
  run('add', 'note.txt')
  // A tree reference is enough to resolve HEAD:note.txt without creating commits.
  writeFileSync(join(app, '.git', 'HEAD'), run('write-tree'))
  writeFileSync(path, 'revised')
  const invoke = call(async () => assert.fail('read-only'))
  assert.match(String(await invoke('git_diff', 'note.txt')), /- initial\n\+ revised/)
  writeFileSync(join(app, '.env.local'), 'hidden')
  const signal = new AbortController().signal
  const review = await reviewWorkspace(app, profile, signal, null)
  assert.ok('files' in review)
  assert.deepEqual(review.files, ['note.txt'])
  const selected = await reviewWorkspace(app, profile, signal, 'note.txt')
  assert.ok('diff' in selected && selected.diff.includes('+ revised'))
  await assert.rejects(reviewWorkspace(app, profile, signal, '../outside'))
  await assert.rejects(reviewWorkspace(app, profile, signal, '.env.local'))
  writeFileSync(join(app, '.gitignore'), 'note.txt\n')
  await assert.rejects(invoke('git_diff', 'note.txt'), /ignored by Git/)
  await assert.rejects(invoke('git_diff', join(docs, 'note.txt')))
})
