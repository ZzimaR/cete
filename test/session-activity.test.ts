import assert from 'node:assert/strict'
import test from 'node:test'
import type { AttentionSnapshot, PublicBotRecord, TaskActivity } from '../packages/contracts/src/types.ts'
import { activityFile } from '../packages/contracts/src/workspacePreview.ts'
import { legacySessionId } from '../packages/contracts/src/sessions/catalog.ts'
import { sessionActivity } from '../packages/workbench/src/features/attention/sessionActivity.ts'
import { activityStep, taskActivity, type TaskProgress } from '../packages/core/src/tasks/progress.ts'

test('activity only discloses a previewable basename from a complete file argument', () => {
  const file = (file_path: string, tool = 'read') => activityFile(tool, JSON.stringify({ file_path, content: 'private' }))
  assert.equal(file('src\\test.ts', 'write'), 'test.ts')
  assert.equal(file('./数据/季度.csv'), '季度.csv')
  for (const path of ['C:\\private\\file.ts', '/etc/keys.json', '.ssh/config.json', 'credentials.json', 'some/../a.ts',
    'notes/.env.local', 'secrets.yml', 'src/abc\u202E.ts', 'sk-' + 'a'.repeat(48) + '.md']) assert.equal(file(path), undefined)
  assert.equal(file('result.md', 'shell'), undefined)
  assert.equal(activityFile('edit', '{"file_path":"secret.md","text":'), undefined)
})

test('a pending tool keeps precedence over a more recent result without sharing raw input', () => {
  const live: TaskProgress = { startedAtMs: 1, lastActivityAtMs: 1, recentSteps: [], stepCount: 0, previewText: '' }
  const events = taskActivity(live, () => {}, () => {})
  const read = { name: 'read', callId: 'a', status: 'running', argsPreview: '{"file_path":"src/index.ts"}', startedAtMs: 1 } as const
  events.onToolCall!(read)
  events.onToolCall!({ ...read, callId: 'b', name: 'bash', argsPreview: '{"command":"private"}' })
  events.onToolResult!({ ...read, callId: 'b', name: 'bash', status: 'done', resultPreview: 'private' })
  assert.equal(activityStep(live)?.file, 'index.ts')
  assert.doesNotMatch(JSON.stringify(live.recentSteps), /private|file_path|src/)
  events.onToolResult!({ ...read, status: 'done' })
  assert.equal(activityStep(live)?.status, 'done')
})

test('session rows keep approvals, foreground members, reviewers and prerequisites in their own session', () => {
  const task: TaskActivity = { conversationId: 'room', taskId: 'a', ownerId: 'dev', status: 'running' }
  const snapshot: AttentionSnapshot = {
    tasks: [], failures: [], commands: [], running: [],
    approvals: [{ id: 'decision', targetId: 'room', botId: 'dev', taskId: 'a', botName: 'Dev', targetName: 'Room',
      kind: 'tool', tool: 'bash', canRemember: false, createdAtMs: 0, detail: 'private' }],
    activity: [
      task, { ...task, ownerId: 'qa', taskId: 'b', status: 'waiting', dependsOnTaskIds: ['a', 'c'] },
      { ...task, sessionId: 'other', ownerId: 'other', taskId: 'c', reviewPhase: 'review' },
    ],
  }
  const key = legacySessionId('room')
  const bots = new Map(['dev', 'qa', 'other'].map(id => [id, { id, name: id } as PublicBotRecord]))
  const { sessions, byTask } = sessionActivity(snapshot, new Map([[key, {
    targetId: 'room', speakerId: 'writer', phase: 'working', label: 'draft',
    speakers: new Map([['writer', { phase: 'working', label: 'draft' }]]),
  }]]), bots)
  assert.deepEqual(sessions.get(key)?.map(row => row.ownerId), ['dev', 'writer', 'qa'])
  assert.equal(byTask.get('a')?.state, 'approval')
  assert.doesNotMatch(JSON.stringify(sessions.get(key)), /other|private/)
  assert.match(byTask.get('b')!.label, /dev/)
  assert.equal(sessions.get('other')![0]!.label, '正在验收')
})
