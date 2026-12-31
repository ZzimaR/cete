import test from 'node:test'
import assert from 'node:assert/strict'
import { realpathSync, renameSync, existsSync, mkdirSync, readFileSync, writeFileSync, symlinkSync } from 'node:fs'
import { sessionDirectory } from '../packages/core/src/session-files.ts'
import { join } from 'node:path'
import { createCeteFetchRoutes } from '../packages/core/src/host.ts'
import { folderGrants, resolveWorkingDirectory } from '../packages/core/src/context/workspace.ts'
import { deliveryHost } from './fixtures/delivery-host.mjs'
import { testTempDir, trackDisposable } from './fixtures/cleanup.ts'

function fixture(t, run) {
  const root = realpathSync.native(testTempDir(t, 'cete-project-'))
  const a = join(root, 'alpha'), b = join(root, 'beta')
  for (const dir of [a,b]) mkdirSync(join(dir, 'src'), { recursive: true })
  // Projects beside Cete's own data are refused, so the data gets a directory of its own.
  const { store, runtime } = deliveryHost(join(testTempDir(t, 'cete-project-data-'), 'data'), run)
  trackDisposable(t, runtime)
  const bot = store.saveBot({ name: 'Writer', mode: 'agent', cwd: b })
  const sid = store.createSession(bot.id, { title: 'One', project: { cwd: a } }).id
  store.configureSession(bot.id, sid, { permission: 'workspace-write' })
  const routes = createCeteFetchRoutes(runtime)
  const request = (path, body) => {
    const route = routes.find(r => r.path === '/api/cete/' + path.split('?')[0])
    return route.fetch(new Request('http://localhost/api/cete/' + path,
      body ? { method: 'POST', body: JSON.stringify(body) } : {}))
  }
  const send = async (sessionId = sid, botId = bot.id) => {
    const response = await request('send', { botId, sessionId, text: 'test', stream: false })
    assert.equal(response.status, 200, await response.text())
    const msg = store.getMessages({ targetId: botId, sessionId }).at(-1)
    assert.equal(msg.status, 'done', msg.error)
    return msg
  }
  const change = (msg, action, sidOverride = sid, entry = msg.changes[0]) =>
    request('changes?botId=' + bot.id + '&sessionId=' + sidOverride + '&message=' + msg.id + '&change=' + entry.id,
      action && { action, confirm: entry.id })
  return { store, runtime, root, a, b, bot, sid, request, send, change }
}

test('Project notes, cwd, history, preview, clean sessions and branches use the exact target and root', async t => {
  const seen = []
  const { store, bot, a, b, sid, request, send } = fixture(t, ({ cwd, system }) => {
    seen.push({ cwd, system })
    return 'checked'
  })
  const botId = bot.id
  const create = (cwd, contextMode) => store.createSession(bot.id, { title: 'X', project: { cwd }, contextMode }).id
  const other = create(b), same = create(a), clean = create(a, 'clean')
  const alpha = store.projectFor(botId, sid)
  const notes = { action: 'notes', id: alpha.id, targetId: botId, notes: 'PROJECT_ALPHA_ONLY', expected: '' }
  assert.equal((await request('projects', notes)).status, 200)
  assert.equal((await request('projects', notes)).status, 409)
  assert.equal((await request('projects', { ...notes, notes: 'sk-' + 'x'.repeat(45) })).status, 400)
  const msg = await send()
  await send(same)
  await send(other)
  await send(clean)
  store.configureSession(botId, sid, { permission: 'danger-full-access' })
  const branch = store.branchSession(botId, sid, msg.id, { title: 'fork' })
  assert.equal(branch.project.cwd, a)
  assert.equal(branch.permission, undefined)
  assert.equal(store.branchSession(botId, sid, msg.id, { permission: 'read-only' }).permission, 'read-only')
  assert.deepEqual(seen.map(row => row.cwd), [a, a, b, a])
  assert.deepEqual(seen.map(row => row.system.includes(notes.notes)), [true, true, false, false])
  assert.equal(store.requireBot(bot.id).cwd, b)
  const configure = { action: 'configure', botId, sessionId: sid }
  assert.equal((await request('sessions', { ...configure, project: { cwd: b } })).status, 400)
  assert.equal((await request('sessions', { ...configure, permission: 'unknown' })).status, 400)
  assert.equal((await request('sessions', { ...configure, project: { cwd: a, extraCwds: [b] } })).status, 200)
  assert.equal(store.getSession(botId, sid).project.extraCwds[0], b)
  assert.equal(store.getSession(botId, sid).permission, 'danger-full-access')
  assert.deepEqual(store.getSession(botId, same).project.extraCwds, [])
  const preview = async (id, file) => (await (await request('workspace-preview?botId=' + botId +
    '&sessionId=' + id + '&file=' + encodeURIComponent(file))).json()).text
  writeFileSync(join(a, 'src/demo.ts'), 'project A')
  writeFileSync(join(b, 'src/demo.ts'), 'project B')
  assert.equal(await preview(sid, 'src/demo.ts'), 'project A')
  assert.equal(await preview(other, 'src/demo.ts'), 'project B')
  assert.equal(await preview(sid, '../beta/src/demo.ts'), null)
  writeFileSync(join(a, 'src/logo.png'), Buffer.from('89504e470d0a1a0a', 'hex'))
  assert.match(await preview(sid, 'src/logo.png'), /^data:image\/png;base64,/)
  writeFileSync(join(a, 'src/logo.png'), '<svg/>')
  assert.equal(await preview(sid, 'src/logo.png'), null)
  const recent = async () => (await (await request('projects')).json()).projects.filter(item => item.openedAtMs).map(item => item.cwd)
  await request('projects', { action: 'open', cwd: a })
  assert.deepEqual(await recent(), [a])
  await request('projects', { action: 'hide', id: alpha.id })
  assert.deepEqual(await recent(), [])
  assert.ok(existsSync(join(a, 'src/demo.ts')))
})

test('A streaming room accepts access edits without releasing its run or changing the room defaults', async t => {
  const started = Promise.withResolvers()
  const release = Promise.withResolvers()
  const { store, bot, a, b, send, request } = fixture(t, async ({ progress }) => {
    progress('working')
    started.resolve()
    await release.promise
    return 'finished'
  })
  const room = store.saveBot({ name: 'Team', kind: 'room', roomMode: 'once', memberIds: [bot.id], cwd: a })
  const row = store.createSession(room.id, { title: 'Shared' })
  const grants = session => folderGrants(store, resolveWorkingDirectory(store, bot, room, session), bot, room, false, session)
  const initial = grants(row)
  const target = { botId: room.id, sessionId: row.id }
  const configure = patch => request('sessions', { ...target, action: 'configure', ...patch })
  const running = send(row.id, room.id)
  await started.promise
  try {
    assert.equal((await configure({ extraCwds: [b, b] })).status, 200)
    assert.equal(initial.current(), false)
    const updated = grants(store.getSession(room.id, row.id))
    assert.deepEqual(updated.extraCwds, [b])
    assert.deepEqual(updated.writeCwds, [a])
    assert.equal(store.listWorkspaceFiles(room.id, false, row.id).extraDirs[0].workspaceDir, b)
    assert.equal((await configure({ memberPermissions: { [bot.id]: 'read-only' } })).status, 200)
    assert.equal(updated.current(), false)
    assert.deepEqual(grants(store.getSession(room.id, row.id)).writeCwds, [])
    assert.equal((await configure({ project: { cwd: b } })).status, 400)
    assert.equal((await configure({ extraCwds: [store.dataDir] })).status, 400)
    assert.equal((await configure({ extraCwds: ['relative'] })).status, 400)
    assert.equal((await configure({ permission: 'read-only' })).status, 200)
    assert.equal((await configure({ extraCwds: [] })).status, 200)
    assert.equal(store.getSession(room.id, row.id).permission, 'read-only')
    const workspace = { cwd: b, extraCwds: [a], writeCwds: [a, b] }
    assert.equal((await configure({ workspace })).status, 200)
    const saved = store.getSession(room.id, row.id)
    assert.deepEqual(saved.workspace, { ...workspace, writeCwds: [b, a] })
    assert.equal(grants(saved).cwd, b)
    assert.deepEqual(grants(saved).writeCwds, [])
    assert.equal(store.listWorkspaceFiles(room.id, false, row.id).workspaceDir, b)
    assert.equal((await request('sessions', { ...target, action: 'archive' })).status, 409)
    assert.equal((await request('send', { ...target, text: 'second', stream: false })).status, 409)
  } finally { release.resolve() }
  assert.equal((await running).text, 'finished')
  assert.equal(store.getSession(room.id, row.id).permission, 'read-only')
  assert.equal(store.getSession(room.id, row.id).extraCwds, undefined)
  assert.equal(store.requireBot(room.id).extraCwds, undefined)
})

test('Recent projects are scoped to the agent or room and hiding one does not remove a shared folder', async t => {
  const { store, bot, a, b, sid, request } = fixture(t, () => 'ok')
  const peer = store.saveBot({ name: 'Peer', mode: 'agent' })
  const room = store.openStarter('room-council')
  const alpha = store.getSession(bot.id, sid).project.id
  const listed = async targetId => (await (await request('projects?targetId=' + targetId)).json()).projects
  const recent = async id => (await listed(id)).filter(project => project.openedAtMs !== undefined).map(project => project.cwd)
  store.openProject(a)
  assert.deepEqual(await recent(bot.id), [a])
  assert.deepEqual(await listed(peer.id), [])
  assert.deepEqual(await listed(room.id), [])
  assert.equal((await request('projects', { action: 'hide', id: alpha, targetId: peer.id })).status, 404)
  const opened = await request('projects', { action: 'open', cwd: b, targetId: room.id })
  assert.equal(opened.status, 200)
  const draftProject = (await opened.json()).projects[0]
  assert.equal(draftProject.cwd, b)
  assert.deepEqual(await recent(room.id), [b])
  assert.deepEqual(await recent(bot.id), [a])
  assert.deepEqual(await recent(peer.id), [])
  assert.equal((await request('projects', { action: 'hide', id: draftProject.id, targetId: room.id })).status, 200)
  assert.deepEqual(await recent(room.id), [])
  assert.equal((await listed(room.id))[0].id, draftProject.id, 'Hiding a folder must not break existing drafts')
  store.deleteBot(room.id)
  const replacement = store.openStarter(room.id)
  assert.equal(replacement.id, room.id)
  assert.deepEqual(await listed(replacement.id), [], 'Recreating a room must not expose the previous room’s draft folders')
  const peerSession = store.createSession(peer.id, { title: 'Also alpha', project: { cwd: a, extraCwds: [b] } })
  assert.deepEqual(await recent(peer.id), [a])
  assert.deepEqual((await listed(peer.id)).map(project => project.cwd), [a])
  assert.equal((await request('projects', { action: 'hide', id: alpha, targetId: bot.id })).status, 200)
  assert.deepEqual(await recent(bot.id), [])
  assert.deepEqual(await recent(peer.id), [a])
  assert.equal(store.getSession(peer.id, peerSession.id).project.id, alpha)
  assert.equal((await request('projects', { action: 'open', cwd: a, targetId: bot.id })).status, 200)
  assert.deepEqual(await recent(bot.id), [a])
})

test('An aliased data parent preserves managed file listing and exact versions without allowing workspace links', async t => {
  const temp = realpathSync.native(testTempDir(t, 'cete-alias-'))
  const alias = join(temp, 'alias')
  const root = join(temp, 'root')
  mkdirSync(root)
  symlinkSync(root, alias, process.platform === 'win32' ? 'junction' : 'dir')
  const { store, runtime } = deliveryHost(join(alias, 'data'), async ({ cwd, tool }) => {
    await tool('write', { file_path: 'notes.md', content: 'updated' }, async () => writeFileSync(join(cwd, 'notes.md'), 'updated'))
    return 'saved'
  })
  trackDisposable(t, runtime)
  const bot = store.saveBot({ name: 'Writer', mode: 'agent' })
  await runtime.ask({ botIdOrName: bot.id, text: 'Update notes' })
  assert.equal(store.getMessages(bot.id).at(-1).changes[0].file, 'notes.md')
  const snapshot = store.listWorkspaceFiles(bot.id)
  assert.equal(snapshot.files[0].name, 'notes.md')
  renameSync(snapshot.workspaceDir, snapshot.workspaceDir + '-old')
  symlinkSync(snapshot.workspaceDir + '-old', snapshot.workspaceDir, process.platform === 'win32' ? 'junction' : 'dir')
  assert.equal(store.listWorkspaceFiles(bot.id).status, 'symlink')
})

test('A replaced project root cannot expose a linked folder in the file drawer or preview', async t => {
  const { a, b, bot, sid, store, request } = fixture(t, () => 'ok')
  writeFileSync(join(b, 'hidden.md'), 'private')
  renameSync(a, a + '-old')
  symlinkSync(b, a, process.platform === 'win32' ? 'junction' : 'dir')
  const files = store.listWorkspaceFiles(bot.id, false, sid)
  assert.equal(files.status, 'symlink')
  assert.deepEqual(files.files, [])
  const preview = await request('workspace-preview?botId=' + bot.id + '&sessionId=' + sid + '&file=hidden.md')
  assert.equal((await preview.json()).text, null)
})

test('A turn records only successful file tools, merges writes, preserves pre-existing edits and rejects stale undo', async t => {
  const { a, b, bot, store, change, send, sid } = fixture(t, async ({ cwd, tool }) => {
    const edit = text => tool('write', { file_path: 'src/demo.ts', content: text }, async () => {
      writeFileSync(join(cwd, 'src/demo.ts'), text)
    })
    await edit('draft')
    await edit('one\r\nchanged\r\nthree\r\n')
    writeFileSync(join(cwd, 'unrelated.md'), 'another task')
    await tool('write', { file_path: 'secret.txt' }, async () => writeFileSync(join(cwd, 'secret.txt'), 'sk-' + 'x'.repeat(45)))
    return 'done'
  })
  const path = join(a, 'src/demo.ts')
  writeFileSync(path, 'one\r\nunsaved\r\n')
  const msg = await send()
  assert.equal(msg.changes.length, 1)
  const [entry] = msg.changes
  assert.deepEqual([entry.file, entry.kind, entry.added, entry.removed], ['src/demo.ts','edit',2,1])
  const detail = await (await change(msg)).json()
  assert.equal(detail.before, 'one\r\nunsaved\r\n')
  assert.equal(detail.state, 'applied')
  assert.equal((await change(msg, 'undo')).status, 200)
  assert.equal(readFileSync(path, 'utf8'), detail.before)
  assert.equal((await change(msg, 'undo')).status, 409)
  assert.equal((await change(msg, 'redo')).status, 200)
  assert.equal(readFileSync(path, 'utf8'), detail.after)
  writeFileSync(path, 'user changed this')
  assert.equal((await change(msg, 'undo')).status, 409)
  assert.equal(readFileSync(path, 'utf8'), 'user changed this')
  const other = store.createSession(bot.id, { title: 'Other', project: { cwd: b } })
  assert.equal((await change(msg, 'undo', other.id)).status, 409)
  store.configureSession(bot.id, sid, { permission: 'read-only' })
  writeFileSync(path, detail.after)
  assert.equal((await change(msg, 'undo')).status, 409)
  const record = join(sessionDirectory(store.dataDir, bot.id), 'change-' + entry.id + '.json')
  assert.equal(existsSync(record), true)
  store.deleteMessage({ targetId: bot.id, sessionId: sid }, msg.id)
  assert.equal(existsSync(record), false)
  assert.equal((await change(msg)).status, 409)
})

test('An edit written with LF in a CRLF file is still recorded and can be undone', async t => {
  const before = '\uFEFFone\r\ntwo\r\nthree\r\n'
  const after = '\uFEFF1\r\n2\r\nthree\r\n'
  const { a, change, send } = fixture(t, async ({ cwd, tool }) => {
    await tool('edit', { file_path: 'src/demo.ts', old_string: 'one\ntwo', new_string: '1\n2' }, async () => {
      writeFileSync(join(cwd, 'src/demo.ts'), after)
    })
    return 'done'
  })
  const path = join(a, 'src/demo.ts')
  writeFileSync(path, before)
  const msg = await send()
  assert.deepEqual([msg.changes[0].added, msg.changes[0].removed], [2, 2])
  assert.equal((await change(msg, 'undo')).status, 200)
  assert.equal(readFileSync(path, 'utf8'), before)
})

test('Additions round-trip and a linked parent cannot redirect replay', async t => {
  const { a, b, change, send } = fixture(t, async ({ cwd, tool }) => {
    await tool('write', { file_path: 'src/new.md', content: 'added\n' }, async () => writeFileSync(join(cwd, 'src/new.md'), 'added\n'))
    return 'updated'
  })
  const msg = await send()
  assert.deepEqual(msg.changes.map(c => c.kind), ['add'])
  assert.equal((await change(msg, 'undo')).status, 200)
  assert.equal(existsSync(join(a, 'src/new.md')), false)
  assert.equal((await change(msg, 'redo')).status, 200)
  assert.equal(readFileSync(join(a, 'src/new.md'), 'utf8'), 'added\n')
  assert.equal((await change(msg, 'undo')).status, 200)
  renameSync(join(a,'src'), join(a,'archived'))
  symlinkSync(b, join(a,'src'), process.platform === 'win32' ? 'junction' : 'dir')
  assert.equal((await change(msg, 'redo')).status, 409)
  assert.equal(existsSync(join(b, 'new.md')), false)
})

test('Interleaved updates are excluded from both direct and room receipts', async t => {
  const { a, store, bot, send } = fixture(t, async ({ cwd, tool }) => {
    const path = join(cwd, 'src/a.txt')
    const write = text => tool('write', { file_path: path, content: text }, async () => writeFileSync(path, text))
    await write('first')
    writeFileSync(path, 'concurrent edit')
    await write('second')
    return 'done'
  })
  const msg = await send()
  assert.equal(msg.changes, undefined)
  const room = store.saveBot({ name: 'Group', kind: 'room', roomMode: 'once', memberIds: [bot.id] })
  const shared = store.createSession(room.id, { title: 'Test', project: { cwd: a } })
  assert.equal((await send(shared.id, room.id)).changes, undefined)
  assert.equal(readFileSync(join(a,'src/a.txt'), 'utf8'), 'second')
})

test('Concurrent agents share a file lock, while a different file remains writable', async t => {
  const started = Promise.withResolvers()
  const release = Promise.withResolvers()
  let n = 0
  const { store, a, send } = fixture(t, async ({ cwd, tool }) => {
    const first = ++n === 1
    const write = path => tool('write', { file_path: path, content: 'saved' }, async () => {
      if (first) {
        started.resolve()
        await release.promise
      }
      writeFileSync(join(cwd, path), 'saved')
    })
    if (first) await write('same.md')
    else {
      await assert.rejects(write('same.md'), { code: 'FS_CONFLICT' })
      await write('second.md')
    }
    return 'done'
  })
  const other = store.saveBot({ name: 'Second', mode: 'agent' })
  const session = store.createSession(other.id, { title: 'Shared', project: { cwd: a } })
  const first = send()
  await started.promise
  try {
    const result = await send(session.id, other.id)
    assert.deepEqual(result.changes.map(c => c.file), ['second.md'])
  } finally { release.resolve() }
  assert.deepEqual((await first).changes.map(c => c.file), ['same.md'])
})

test('An external change during a write never becomes a replayable agent result', async t => {
  const { send } = fixture(t, async ({ tool, cwd }) => {
    await tool('write', { file_path: 'doc.md', content: 'agent' }, async () => {
      writeFileSync(join(cwd, 'doc.md'), 'someone else')
    })
    return 'done'
  })
  assert.equal((await send()).changes, undefined)
})

test('Session folders isolate grants, history and undo for identical relative paths', async t => {
  const { a, b, bot, store, change, request, send, sid } = fixture(t, async ({ tool }) => {
    for (const [dir, content] of [[a, 'first'], [b, 'second']]) {
      const file = join(dir, 'src/demo.ts')
      await tool('write', { file_path: file, content }, async () => writeFileSync(file, content))
    }
    return 'done'
  })
  const configure = workspace => request('sessions', { action: 'configure', botId: bot.id, sessionId: sid, workspace })
  const both = { cwd: a, extraCwds: [b], writeCwds: [a, b] }
  for (const invalid of [null, { ...both, cwd: 'relative' }, { ...both, extraCwds: [] },
    { ...both, cwd: store.dataDir }, { ...both, extraCwds: ['relative'] }, { ...both, writeCwds: [123] }]) {
    assert.equal((await configure(invalid)).status, 400)
  }
  assert.equal((await configure(both)).status, 200)
  const msg = await send()
  assert.deepEqual(msg.changes.map(entry => entry.folder), ['alpha', 'beta'])
  const [first, second] = msg.changes
  assert.equal((await configure({ cwd: b, extraCwds: [a], writeCwds: [b] })).status, 200)
  assert.equal(store.getSession(bot.id, sid).permission, 'workspace-write')
  assert.equal(store.projectFor(bot.id, sid).cwd, a)
  assert.equal(store.listWorkspaceFiles(bot.id, false, sid).workspaceDir, b)
  assert.equal((await change(msg, 'undo', sid, first)).status, 409)
  assert.equal((await change(msg, 'undo', sid, second)).status, 200)
  assert.equal(readFileSync(join(a, 'src/demo.ts'), 'utf8'), 'first')
  assert.equal(existsSync(join(b, 'src/demo.ts')), false)
  assert.equal((await configure({ ...both, extraCwds: [], writeCwds: [a] })).status, 200)
  assert.equal((await change(msg, 'redo', sid, second)).status, 409)
  assert.equal((await configure({ ...both, extraCwds: [join(a, 'src')], writeCwds: [a] })).status, 200)
  assert.equal((await change(msg, 'undo', sid, first)).status, 409)
})

test('Moving a registered project follows its path after promotion without granting a colliding read-only root', t => {
  const { bot, sid, store, root, a, b } = fixture(t)
  const dest = join(root, 'moved')
  mkdirSync(dest)
  const project = store.projectFor(bot.id, sid)
  store.configureSession(bot.id, sid, { workspace: { cwd: b, extraCwds: [a], writeCwds: [a] } })
  const other = store.createSession(bot.id, { title: 'Both', project: { cwd: a },
    workspace: { cwd: a, extraCwds: [dest], writeCwds: [a] } })
  store.moveProject(project.id, dest)
  assert.deepEqual(store.getSession(bot.id, sid).workspace, { cwd: b, extraCwds: [dest], writeCwds: [dest] })
  assert.deepEqual(store.getSession(bot.id, other.id).workspace, { cwd: dest, extraCwds: [], writeCwds: [] })
})
