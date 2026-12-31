import { extractExplicitRoomMentions } from '../packages/contracts/src/mentions.ts'
import { folderReference } from '../packages/contracts/src/sessions/workspace.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdirSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { CeteStore } from '../packages/core/src/store.ts'
import { folderGrants, resolveEffectivePermission, resolveWorkingDirectory } from '../packages/core/src/context/workspace.ts'
import { clipMarkdown } from '../packages/core/src/text.ts'
import { continueMarkdownList } from '../packages/workbench/src/features/conversation/listFormat.ts'
import { toolActivity } from '../packages/workbench/src/features/conversation/toolActivity.ts'
import { linkedFile } from '../packages/workbench/src/components/markdown/linkedFile.ts'
import { testTempDir } from './fixtures/cleanup.ts'

test('Room and direct session permissions resolve cleanly with per-member overrides and room freeze', t => {
  const dir = realpathSync.native(testTempDir(t, 'cete-perm-model-'))
  const project = join(dir, 'repo')
  mkdirSync(project, { recursive: true })
  const store = new CeteStore(join(dir, 'data'), { seedDefaults: false })

  const dev = store.saveBot({ name: 'Developer', mode: 'agent', permissionPreset: 'auto' })
  const reviewer = store.saveBot({ name: 'Reviewer', mode: 'agent', permissionPreset: 'read-only' })
  const lead = store.saveBot({ name: 'Lead', mode: 'agent', permissionPreset: 'danger-full-access' })
  const room = store.saveBot({ name: 'Team', kind: 'room', memberIds: [lead.id, dev.id, reviewer.id] })

  // Opening a project session in a room honors each member's permission by default (no forced read-only trap).
  const roomSession = store.createSession(room.id, { title: 'repo', project: { cwd: project } })
  const ws = resolveWorkingDirectory(store, dev, room, roomSession)
  assert.equal(resolveEffectivePermission(dev, roomSession, true), 'auto')
  assert.equal(resolveEffectivePermission(reviewer, roomSession, true), 'read-only')
  assert.equal(resolveEffectivePermission(lead, roomSession, true), 'danger-full-access')
  assert.deepEqual(folderGrants(store, ws, dev, room, false, roomSession).writeCwds, [project])
  assert.deepEqual(folderGrants(store, ws, reviewer, room, false, roomSession).writeCwds, [])
  assert.deepEqual(folderGrants(store, ws, lead, room, false, roomSession).writeCwds, [project])

  // Per-member override applies only to this room session and survives reload.
  const unaffected = folderGrants(store, ws, reviewer, room, false, roomSession)
  const updated = store.configureSession(room.id, roomSession.id, {
    memberPermissions: { [dev.id]: 'danger-full-access', [lead.id]: 'read-only' },
  })
  assert.deepEqual(updated.memberPermissions, { [dev.id]: 'danger-full-access', [lead.id]: 'read-only' })
  assert.equal(resolveEffectivePermission(dev, updated, true), 'danger-full-access')
  assert.equal(unaffected.current(), true)
  assert.equal(resolveEffectivePermission(lead, updated, true), 'read-only')
  assert.deepEqual(folderGrants(store, ws, lead, room, false, updated).writeCwds, [])

  // Room-wide read-only freeze overrides every member.
  const frozen = store.configureSession(room.id, roomSession.id, { permission: 'read-only', memberPermissions: updated.memberPermissions })
  assert.equal(resolveEffectivePermission(dev, frozen, true), 'read-only')
  assert.deepEqual(folderGrants(store, ws, dev, room, false, frozen).writeCwds, [])

  // Inspect-only review tasks always stay read-only even if member override is full access.
  assert.equal(resolveEffectivePermission(dev, updated, true, true), 'read-only')
  assert.deepEqual(folderGrants(store, ws, dev, room, true, updated).writeCwds, [])

  // Direct chat session switches independently per session.
  const dm1 = store.createSession(dev.id, { title: 'one', project: { cwd: project } })
  const dm2 = store.createSession(dev.id, { title: 'two', project: { cwd: project }, permission: 'read-only' })
  assert.equal(resolveEffectivePermission(dev, dm1, false), 'auto')
  assert.equal(resolveEffectivePermission(dev, dm2, false), 'read-only')
  const dm1Elevated = store.configureSession(dev.id, dm1.id, { permission: 'danger-full-access' })
  assert.equal(resolveEffectivePermission(dev, dm1Elevated, false), 'danger-full-access')
  assert.equal(resolveEffectivePermission(dev, store.getSession(dev.id, dm2.id), false), 'read-only')
})

test('clipMarkdown preserves Markdown structure and closes fences or dangling inline backticks', () => {
  const sample = [
    '### @Developer — Candidate Inspection Findings',
    '',
    '**Blocking defects found:** None.',
    '',
    '#### Direct evidence verified',
    '- **BotEditorModal.tsx:** lines 494-495.',
    '- `AgentOverview` renders `现在` / `Now`, `最近的工作`.',
  ].join('\n')

  const clipped = clipMarkdown(sample, 130)
  assert.ok(clipped.includes('\n'), 'must preserve newlines so heading does not swallow body')
  assert.ok(clipped.startsWith('### @Developer — Candidate Inspection Findings\n'))
  assert.equal((clipped.match(/`/g) ?? []).length % 2, 0, 'inline backticks stay balanced')

  const fenced = 'Intro\n```tsx\nconst a = 1\nconst b = 2\nconst c = 3\nconst d = 4\n```'
  const clippedFence = clipMarkdown(fenced, 36)
  assert.equal((clippedFence.match(/```/g) ?? []).length, 2, 'open code fence is closed')
})

test('continueMarkdownList handles ordered, bullet, task, quote, empty exit, and fenced code blocks', () => {
  assert.deepEqual(continueMarkdownList('1. First item', 13, 13), { text: '1. First item\n2. ', cursor: 17 })
  assert.deepEqual(continueMarkdownList('  2) Nested', 11, 11), { text: '  2) Nested\n  3) ', cursor: 17 })
  assert.deepEqual(continueMarkdownList('1、第一项', 5, 5), { text: '1、第一项\n2、', cursor: 8 })
  assert.deepEqual(continueMarkdownList('- Bullet', 8, 8), { text: '- Bullet\n- ', cursor: 11 })
  assert.deepEqual(continueMarkdownList('- [x] Done', 10, 10), { text: '- [x] Done\n- [ ] ', cursor: 17 })
  assert.deepEqual(continueMarkdownList('> Quote', 7, 7), { text: '> Quote\n> ', cursor: 10 })
  assert.deepEqual(continueMarkdownList('1. First\n2. ', 12, 12), { text: '1. First\n', cursor: 9 })
  assert.equal(continueMarkdownList('```ts\n1. code', 13, 13), null)
})

test('linkedFile resolves file:/// URIs with line anchors and toolActivity classifies ACP tool titles', () => {
  const workspace = {
    root: 'E:\\cete',
    room: 'room-1',
    names: new Set(['packages/workbench/src/features/agents/BotEditorModal.tsx']),
    pattern: /$/,
  }
  assert.equal(
    linkedFile(workspace, 'file:///E:/cete/packages/workbench/src/features/agents/BotEditorModal.tsx#L468-L501'),
    'packages/workbench/src/features/agents/BotEditorModal.tsx',
  )
  assert.equal(toolActivity('File packages/workbench/src/app/App.tsx'), 'read')
  assert.equal(toolActivity('Search BotEditorModal'), 'search')
  assert.equal(toolActivity('Run pnpm test'), 'command')
})

test('Folder references disambiguate matching names without addressing room members', () => {
  const paths = ['/one/apps/server', '/two/apps/server', '/workspace/my @Tester repo']
  assert.equal(folderReference(paths[0]!, paths), '@`one/apps/server`')
  assert.equal(folderReference(paths[1]!, paths), '@`two/apps/server`')
  const refs = paths.map(path => folderReference(path, paths)).join(' ')
  const members = [{ id: 'a', name: 'server' }, { id: 'b', name: 'Tester' }]
  assert.deepEqual(extractExplicitRoomMentions(refs, members), [])
  assert.deepEqual(extractExplicitRoomMentions('@Tester ' + refs, members), [members[1]])
})
