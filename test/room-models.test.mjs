import assert from 'node:assert/strict'
import test from 'node:test'
import { CeteStore, toPublicBot } from '../packages/core/src/store.ts'
import { resolveModelRoute } from '../packages/core/src/model-routing.ts'
import { testTempDir } from './fixtures/cleanup.ts'

const llm = {
  resolveModelInfo: (_, model) => model === 'review' ? {} : {
    reasoning: { efforts: ['off', 'low', 'high', 'max'].map(id => ({ id, name: id })) },
  },
  listProviders: () => [{ id: 'local' }],
  listModels: () => ['personal', 'research', 'review'].map(id => ({ id, provider: 'local', name: id })),
}
const ctx = { get: name => name === 'llm' ? llm : undefined }
const selection = model => ({ provider: 'local', model })
const route = (agent, room) => resolveModelRoute(ctx, agent, {}, { room })

test('room models are independent of the agent and each other, persist and reset', async t => {
  const dir = testTempDir(t, 'cete-room-models-')
  const store = new CeteStore(dir, { seedDefaults: false })
  const agent = store.saveBot({ name: 'Lead', mode: 'agent', permissionPreset: 'read-only',
    modelConfig: { source: 'dsh', ...selection('personal') } })
  const create = (name, model) => store.saveBot({ name, kind: 'room', memberIds: [agent.id],
    memberModels: { [agent.id]: selection(model) } })
  const first = create('A', 'research')
  const second = create('B', 'review')
  const edit = { id: first.id, name: first.name }
  store.saveBot({ ...edit, channelMemory: 'Keep the route' })
  const restored = new CeteStore(dir, { seedDefaults: false }).requireBot(first.id)
  assert.deepEqual(toPublicBot(restored).memberModels, first.memberModels)
  assert.equal((await route(agent, restored)).model, 'research')
  assert.equal((await route(agent, second)).model, 'review')
  assert.equal((await route(agent)).model, 'personal')
  assert.equal((await route(agent, store.saveBot({ ...edit, memberModels: {} }))).model, 'personal')
  assert.deepEqual(store.requireBot(agent.id), agent)
  store.saveBot({ id: second.id, name: second.name, memberIds: [] })
  assert.equal(store.requireBot(second.id).memberModels, undefined)
  store.saveBot({ ...edit, memberModels: first.memberModels })
  store.deleteBot(agent.id)
  assert.equal(store.requireBot(first.id).memberModels, undefined)
})

test('room selections cannot carry secrets, grant access, select an outsider or silently reroute', async t => {
  const store = new CeteStore(testTempDir(t, 'cete-room-models-'), { seedDefaults: false })
  const agent = store.saveBot({ name: 'Researcher', modelConfig: { source: 'dsh', ...selection('personal') } })
  const room = { name: 'Team', kind: 'room', memberIds: [agent.id] }
  for (const invalid of [{ other: selection('review') }, null, [], { [agent.id]: { model: 'review' } },
    { [agent.id]: {} }, { [agent.id]: { reasoningEffort: 'constructor' } },
    { [agent.id]: { ...selection('review'), reasoningEffort: 3 } },
    { [agent.id]: { ...selection('review'), apiKey: 'fixture' } },
    { [agent.id]: { ...selection('review'), permissionPreset: 'danger-full-access' } }]) {
    assert.throws(() => store.saveBot({ ...room, memberModels: invalid }), /Invalid room member model/)
  }
  const target = store.saveBot({ ...room, memberModels: { [agent.id]: selection('disconnected') } })
  await assert.rejects(route(agent, target), { code: 'CETE_MODEL_UNAVAILABLE' })
  assert.equal((await route(agent, { ...target, memberIds: [] })).model, 'personal')
  const legacy = { ...agent, modelConfig: { source: 'custom', model: 'legacy', baseUrl: 'https://example.org/api' } }
  assert.equal((await route(legacy, target)).source, 'custom')
})

test('room effort can follow the agent model, and never changes another conversation', async t => {
  const dir = testTempDir(t, 'cete-room-effort-')
  const store = new CeteStore(dir, { seedDefaults: false })
  const agent = store.saveBot({ name: 'Coder', modelConfig: { source: 'dsh', ...selection('personal'), reasoningEffort: 'low' } })
  const room = store.saveBot({ name: 'Team', kind: 'room', memberIds: [agent.id],
    memberModels: { [agent.id]: { reasoningEffort: 'max' } } })
  const restored = toPublicBot(new CeteStore(dir, { seedDefaults: false }).requireBot(room.id))
  assert.equal((await route(agent, restored)).reasoningEffort, 'max')
  assert.equal((await route(agent)).reasoningEffort, 'low')
  const changed = store.saveBot({ id: agent.id, name: agent.name, modelConfig: { source: 'dsh', ...selection('research') } })
  assert.equal((await route(changed, restored)).model, 'research')
  assert.equal((await route(changed, restored)).reasoningEffort, 'max')
  assert.equal((await resolveModelRoute(ctx, changed, {}, { room: restored, purpose: 'routing' })).reasoningEffort, 'off')
  const update = memberModels => store.saveBot({ id: room.id, name: room.name, memberModels })
  assert.equal((await route(agent, update({ [agent.id]: { ...selection('review'), reasoningEffort: 'high' } }))).reasoningEffort, undefined)
  assert.equal((await route(agent, update({}))).reasoningEffort, 'low')
})
