import './plan-fixture.ts'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { describeModel, readModelOptions, type ModelOptions } from '@cete/contracts/model-options.ts'
import type { ProviderId } from '@cete/contracts/providers.ts'
import { listedModels } from '../official/plans/chatgpt/index.ts'
import { checkConnection, ModelClient } from '../src/runtime/providers.ts'
import { preferenceClass } from './preferences-fixture.ts'

async function saved(t: TestContext) {
  const Preferences = await preferenceClass()
  const dir = mkdtempSync(join(tmpdir(), 'cete-model-options-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const load = (planInstalled?: (id: string) => boolean) => {
    const preferences = new Preferences(dir, undefined, planInstalled)
    preferences.planStates = () => ({ chatgpt: { accounts: [], active: 'one', models: [
      { slug: 'gpt-6.1-terra', name: 'Terra', fast: true, contextWindow: 272_000 }, { slug: 'gpt-6.2-sol', name: 'Sol' }] } })
    return preferences
  }
  return { load, file: join(dir, 'settings.json') }
}

test('Damaged options are left out one by one', () => {
  assert.deepEqual(readModelOptions({ name: '  Mine ', effort: 'high', levels: 'max', fast: false, contextWindow: 64_000, compactAt: 70, images: true }),
    { name: 'Mine', effort: 'high', levels: 'max', fast: false, contextWindow: 64_000, compactAt: 70, images: true })
  assert.deepEqual(readModelOptions({ name: 'Kept', effort: 'toString', levels: 'low', fast: 1, contextWindow: 12, compactAt: 71, images: 'yes', other: 1 }), { name: 'Kept' })
  for (const value of [undefined, null, 'x', {}, { name: ' ' }]) assert.equal(readModelOptions(value), undefined)
})

test('Options are saved per model, survive a restart and can be taken back', async t => {
  const { load, file } = await saved(t)
  const options = { name: 'Big', contextWindow: 128_000, compactAt: 60, levels: 'xhigh', effort: 'high', images: false } satisfies ModelOptions
  const change = (value: Record<string, ModelOptions | null>) => load().save({ updateProvider: { id: 'openrouter', options: value } }).modelOptions.openrouter
  assert.deepEqual(change({ 'maker/a': options, 'maker/b': { name: 'Other' } }), { 'maker/a': options, 'maker/b': { name: 'Other' } })
  assert.deepEqual(load().publicSettings().modelOptions.openrouter?.['maker/a'], options)
  assert.deepEqual(change({ 'maker/a': null }), { 'maker/b': { name: 'Other' } })
  // Other changes to the provider leave them alone.
  load().save({ updateProvider: { id: 'openrouter', models: ['maker/b'] } })
  assert.deepEqual(load().publicSettings().modelOptions.openrouter, { 'maker/b': { name: 'Other' } })
  const stored = JSON.parse(readFileSync(file, 'utf8'))
  stored.profiles.openrouter.options = { 'maker/b': { name: 'Other', compactAt: 5 }, 'not a model': { name: 'x' }, 'maker/c': 'broken' }
  writeFileSync(file, JSON.stringify(stored))
  assert.deepEqual(load().publicSettings().modelOptions.openrouter, { 'maker/b': { name: 'Other' } })
})

test('The strength of the default model is one setting, wherever it is changed', async t => {
  const { load } = await saved(t)
  const model = 'gpt-6.1-terra'
  load().save({ provider: 'chatgpt', model })
  const effort = () => { const settings = load().publicSettings(); return [settings.reasoningEffort, describeModel(settings, 'chatgpt', model).effort] }
  assert.deepEqual(effort(), ['medium', 'medium'])
  for (const level of ['high', 'off'] as const) {
    load().save({ updateProvider: { id: 'chatgpt', options: { [model]: { effort: level } } } })
    assert.deepEqual(effort(), [level, level])
  }
  load().save({ reasoningEffort: 'low' })
  assert.deepEqual(effort(), ['low', 'low'])
  assert.equal(load().publicSettings().modelOptions.chatgpt?.[model]?.effort, 'low')
  load().save({ updateProvider: { id: 'chatgpt', options: { [model]: null } } })
  assert.deepEqual(effort(), ['medium', 'medium'])
  // A strength that belongs to another model never changes the default one.
  load().save({ updateProvider: { id: 'chatgpt', options: { 'gpt-6.2-sol': { effort: 'max' } } } })
  assert.deepEqual(effort(), ['medium', 'medium'])
  assert.equal(load().save({ model: 'gpt-6.2-sol' }).reasoningEffort, 'max')
})

test('Requests follow the options of their model', async t => {
  const bodies: Record<string, unknown>[] = []
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    bodies.push(JSON.parse(String(init.body)))
    return new Response('data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n')
  })
  const client = (options: ModelOptions, id: ProviderId = 'openrouter', model = 'maker/a') => new ModelClient(() => ({
    provider: 'deepseek-official', model: 'deepseek-flash', reasoningEffort: 'off', maxToolSteps: 3,
    enabledModels: { [id]: [model] }, modelOptions: { [id]: { [model]: options } },
  }), () => 'key')
  const send = async (options: ModelOptions, extra = {}) => {
    await Array.fromAsync(client(options).stream({ messages: [], provider: 'openrouter', model: 'maker/a', ...extra }))
    return bodies.pop()!.reasoning_effort
  }
  assert.equal(await send({}), undefined)
  assert.equal(await send({ levels: 'xhigh' }), 'medium')
  assert.equal(await send({ levels: 'xhigh', effort: 'xhigh' }), 'xhigh')
  assert.equal(await send({ levels: 'xhigh', effort: 'xhigh' }, { reasoningEffort: 'low' }), 'low')
  assert.equal(await send({ levels: 'none', effort: 'high' }), undefined)

  for (const [model, reasoningEffort, expected] of [
    ['gemini-3-flash', 'minimal', 'minimal'], ['gemini-2.5-flash', 'off', 'none'],
    ['gemini-3-pro-preview', 'medium', 'high'], ['unknown', 'max', undefined],
  ] as const) {
    await Array.fromAsync(client({}, 'gemini', model).stream({ messages: [], provider: 'gemini', model, reasoningEffort }))
    assert.equal(bodies.pop()!.reasoning_effort, expected)
  }

  const tuned = client({ name: 'Mine', contextWindow: 64_000, compactAt: 80, images: false })
  assert.deepEqual(tuned.resolveModelInfo('openrouter', 'maker/a'), { context: { contextWindow: 64_000, compactAt: 80 } })
  assert.deepEqual(tuned.listModels('openrouter'), [{ id: 'maker/a', name: 'Mine', provider: 'openrouter', inputModalities: ['text'] }])
  const picture = [{ role: 'user', content: [{ type: 'image', url: 'data:image/png;base64,AAAA' }] }]
  await assert.rejects(Array.fromAsync(tuned.stream({ messages: picture as never, provider: 'openrouter', model: 'maker/a' })), /不接收图片/)
  assert.equal(bodies.length, 0)
})

test('Desktop keeps the saving policy and ignores retired Coda settings on upgrade', async t => {
  const { load, file } = await saved(t)
  assert.deepEqual(load().publicSettings().config, {
    memoryWritePolicy: 'local', memoryAtlas: true, backgroundModelMode: 'off',
  })
  const config = { memoryWritePolicy: 'manual', backgroundModelMode: 'follow_bot', memoryAtlas: false }
  writeFileSync(file, JSON.stringify({ config: { ...config, codaMode: 'enhanced', codaPort: 8089, codaChannel: 'auto' } }))
  const preferences = load()
  assert.deepEqual(preferences.publicSettings().config, config)
  preferences.save({ notifications: false })
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')).config, config)
})

test('model lists provide exact levels and defaults without generation or arbitrary metadata', async t => {
  const { load } = await saved(t)
  const entry = { id: 'test-engine', supported_reasoning_levels: [{ effort: 'high' }, { effort: 'none' },
    { effort: 'low' }, { effort: 'high' }, { effort: 'secret' }], default_reasoning_level: 'high' }
  const expected = { efforts: ['off', 'low', 'high'], defaultEffort: 'high' }
  const models = listedModels({ models: [{ ...entry, slug: entry.id, visibility: 'list' }] })
  assert.deepEqual(models, [{ slug: entry.id, name: entry.id, ...expected }])
  const prefs = load()
  prefs.planStates = () => ({ chatgpt: { accounts: [], active: 'fixture', models } })
  const active = prefs.save({ provider: 'chatgpt', model: entry.id })
  assert.equal(active.reasoningEffort, 'high')
  assert.deepEqual(describeModel(active, 'chatgpt', entry.id).levels, expected.efforts)
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, 'https://example.org/v1/models')
    assert.equal(init.body, undefined)
    return Response.json({ data: [entry, { id: 'flag', reasoning: true }, { id: 'broken', reasoning_efforts: ['bogus'] }] })
  })
  const result = await checkConnection('', entry.id, 'custom:fixture', 'https://example.org/v1')
  assert.ok('effortCatalog' in result)
  assert.deepEqual({ ...result.effortCatalog }, { [entry.id]: expected })
  const custom = { name: 'Gateway', baseUrl: 'https://example.org/v1', model: entry.id }
  const created = prefs.save({ upsertCustomProvider: { ...custom, models: result.models, effortCatalog: result.effortCatalog } })
  const id = created.customProviders[0]!.id
  const reloaded = load()
  const describe = () => describeModel(reloaded.publicSettings(), id, entry.id)
  assert.equal(describe().effort, 'high')
  assert.deepEqual(describe().levels, expected.efforts)
  reloaded.save({ updateProvider: { id, options: { [entry.id]: { levels: 'none' } } } })
  assert.deepEqual(describe().levels, [])
  reloaded.save({ updateProvider: { id, options: { [entry.id]: null } } })
  assert.deepEqual(describe().levels, expected.efforts)
  reloaded.save({ upsertCustomProvider: { ...custom, id, baseUrl: 'https://other.example.org/v1' } })
  assert.deepEqual(describe().levels, [])
})

test('DeepSeek discovery uses the nested effort list, keeps Off and replaces stale levels on refresh', async t => {
  const { load } = await saved(t)
  const id = 'deepseek-official'
  const model = 'deepseek-flash'
  let supported = ['low', 'high']
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, 'https://api.deepseek.com/models')
    assert.equal(init.body, undefined)
    return Response.json({ data: [{ id: model, effort: { supported_levels: supported, default_level: 'high' } }] })
  })
  const refresh = async () => {
    const result = await checkConnection('fixture', model, id)
    assert.ok('effortCatalog' in result)
    assert.equal(result.effortCatalog?.[model]?.defaultEffort, 'high')
    return load().save({ updateProvider: { id, models: result.models, effortCatalog: result.effortCatalog } })
  }
  load().save({ provider: id, model, reasoningEffort: 'off' })
  const first = describeModel(await refresh(), id, model)
  assert.deepEqual(first.levels, ['off', 'low', 'high'])
  assert.equal(first.effort, 'off')
  supported = ['low', 'high', 'max']
  await refresh()
  assert.deepEqual(describeModel(load().publicSettings(), id, model).levels, ['off', 'low', 'high', 'max'])
})

test('a dormant plugin retains model options without loading an unknown provider or its key', async t => {
  const { file, load } = await saved(t)
  const profile = { model: 'demo', options: { demo: { name: 'Custom name' } }, encryptedKey: 'unavailable' }
  writeFileSync(file, JSON.stringify({
    provider: 'future_plan', model: profile.model,
    profiles: { future_plan: profile, 'deepseek-official': { model: 'deepseek-v4-pro' } },
  }))
  const preferences = load()
  assert.equal(preferences.publicSettings().provider, 'deepseek-official')
  assert.equal(preferences.publicSettings().model, 'deepseek-v4-pro')
  preferences.save({ notifications: false })
  assert.equal(preferences.credentials().future_plan, undefined)
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')).profiles.future_plan, profile)
})

test('a cached plan needs an installed package to resume as the default provider', async t => {
  const { file, load } = await saved(t)
  const model = 'gpt-6.1-terra'
  writeFileSync(file, JSON.stringify({ provider: 'chatgpt', model, profiles: { chatgpt: { model } } }))
  const fallback = load(() => false)
  assert.equal(fallback.publicSettings().provider, 'deepseek-official')
  assert.equal(fallback.publicSettings().model, 'deepseek-flash')
  assert.throws(() => fallback.save({ model }), /Invalid model/)
  const restored = load(id => id === 'chatgpt').publicSettings()
  assert.equal(restored.provider, 'chatgpt')
  assert.equal(restored.model, model)
})

test('legacy settings without a provider retain their DeepSeek model', async t => {
  const { file, load } = await saved(t)
  writeFileSync(file, JSON.stringify({ model: 'deepseek-v4-pro' }))
  assert.equal(load().publicSettings().model, 'deepseek-v4-pro')
})
