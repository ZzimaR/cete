import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { CeteStore } from '../packages/core/src/store.ts'
import { damagedFiles } from '../packages/core/src/storage/damaged.ts'
import { sessionDirectory } from '../packages/core/src/session-files.ts'
import { testTempDir } from './fixtures/cleanup.ts'

function folders(t: TestContext) {
  const root = realpathSync.native(testTempDir(t, 'cete-projects-'))
  const make = (name: string) => { const dir = join(root, name); mkdirSync(dir); return dir }
  return { root, data: join(root, 'data'), a: make('alpha'), b: make('beta') }
}

/** Put the files of the version before projects back in place. */
function downgrade(data: string, notes: { targetId: string; cwd: string; text: string }[], recent: string[]) {
  renameSync(join(data, 'projects.json'), join(data, 'projects.old'))
  for (const { targetId, cwd, text } of notes) {
    writeFileSync(join(sessionDirectory(data, targetId), 'notes-' + createHash('sha256').update(cwd).digest('hex') + '.json'), JSON.stringify(text))
  }
  writeFileSync(join(data, 'recent-projects.json'), JSON.stringify(recent))
}

test('Folders and notes of earlier versions become projects without choosing between different notes', t => {
  const { data, a, b } = folders(t)
  const old = new CeteStore(data)
  const [one, two, three] = ['One', 'Two', 'Three'].map(name => old.saveBot({ name, kind: 'room' }))
  const sessions = [one!, two!, three!].map(room => old.createSession(room.id, { title: 'A', project: { cwd: a } }))
  for (const room of [one!, two!]) old.createSession(room.id, { title: 'B', project: { cwd: b } })
  const notes = [
    { targetId: one!.id, cwd: a, text: 'use pnpm' }, { targetId: two!.id, cwd: a, text: 'use npm' },
    { targetId: one!.id, cwd: b, text: 'same' }, { targetId: two!.id, cwd: b, text: 'same' },
  ]
  downgrade(data, notes, [b, a])
  for (const room of [one!, two!, three!]) {
    const index = join(sessionDirectory(data, room.id), 'index.json')
    const catalog = JSON.parse(readFileSync(index, 'utf8'))
    for (const row of catalog.sessions) delete row.project?.id
    writeFileSync(index, JSON.stringify(catalog))
  }

  const store = new CeteStore(data)
  const at = (cwd: string) => store.listProjects().find(project => project.cwd === cwd)!
  assert.deepEqual(store.listProjects().filter(p => p.openedAtMs).sort((x, y) => y.openedAtMs! - x.openedAtMs!).map(p => p.cwd), [b, a])
  assert.equal(store.getSession(one!.id, sessions[0]!.id).project!.id, at(a).id)
  assert.deepEqual(store.projectNotes(at(b).id, three!.id), { notes: 'same' })
  // Each room keeps using its own text until somebody merges them.
  assert.equal(store.projectNotes(at(a).id, one!.id).notes, 'use pnpm')
  assert.equal(store.projectNotes(at(a).id, two!.id).notes, 'use npm')
  assert.equal(store.projectNotes(at(a).id, three!.id).notes, '')
  assert.equal(store.projectNotes(at(a).id, three!.id).copies!.length, 2)
  assert.throws(() => store.projectNotes(at(a).id, one!.id, { notes: 'x', expected: 'use npm' }), { code: 'CETE_MESSAGE_CONFLICT' })
  store.projectNotes(at(a).id, one!.id, { notes: 'pnpm for everyone', expected: 'use pnpm' })
  assert.deepEqual(store.projectNotes(at(a).id, two!.id), { notes: 'pnpm for everyone' })
  assert.equal(existsSync(join(data, 'recent-projects.json')), false)
  assert.equal(new CeteStore(data).listProjects().length, 2)
})

test('A moved folder keeps its sessions, notes and roles', t => {
  const { root, data, a, b } = folders(t)
  const store = new CeteStore(data)
  const bot = store.saveBot({ name: 'Writer', mode: 'agent', cwd: a, workspaceWriteCwds: [a] })
  const session = store.createSession(bot.id, { title: 'A', project: { cwd: a } })
  store.createSession(bot.id, { title: 'B', project: { cwd: b } })
  const project = store.projectFor(bot.id, session.id)!
  // The original conversation has no folder of its own and follows the default one.
  assert.equal(store.projectFor(bot.id)!.id, project.id)
  store.projectNotes(project.id, bot.id, { notes: 'keep me', expected: '' })
  const moved = join(root, 'moved')
  renameSync(a, moved)
  assert.throws(() => store.moveProject(project.id, b), { code: 'CETE_INVALID_ARGS' })
  assert.throws(() => store.moveProject(project.id, join(root, 'missing')), { code: 'CETE_INVALID_ARGS' })
  store.moveProject(project.id, moved)
  assert.equal(store.getSession(bot.id, session.id).project!.cwd, moved)
  assert.deepEqual([store.requireBot(bot.id).cwd, store.requireBot(bot.id).workspaceWriteCwds], [moved, [moved]])
  assert.equal(store.projectFor(bot.id, session.id)!.id, project.id)
  assert.equal(store.projectNotes(project.id, bot.id).notes, 'keep me')
  assert.equal(new CeteStore(data).listSessions(bot.id).find(row => row.id === session.id)!.project!.cwd, moved)
})

test('A damaged project list is rebuilt with the ids its sessions still name', t => {
  const { data, a } = folders(t)
  const store = new CeteStore(data)
  const bot = store.saveBot({ name: 'Writer', mode: 'agent' })
  const session = store.createSession(bot.id, { title: 'A', project: { cwd: a } })
  const { id } = store.projectFor(bot.id, session.id)!
  writeFileSync(join(data, 'projects.json'), '{"version":')
  assert.equal(store.projectFor(bot.id, session.id)!.id, id)
  assert.deepEqual(damagedFiles(data).map(file => file.kind), ['projects'])
  assert.equal(store.projectFor(bot.id), undefined)
})
