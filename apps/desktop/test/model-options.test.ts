import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { describeModel, readModelOptions, type ModelOptions } from '@cete/contracts/model-options.ts'
import type { ProviderId } from '@cete/contracts/providers.ts'
import { ModelClient } from '../src/runtime/providers.ts'
import { preferenceClass } from './preferences-fixture.ts'

async function saved(t: TestContext) {
  const Preferences = await preferenceClass()
  const dir = mkdtempSync(join(tmpdir(), 'cete-model-options-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const load = () => {
    const preferences = new Preferences(dir)
    preferences.chatGPT = () => ({ accounts: [], active: 'one', models: [
      { slug: 'gpt-6.1-terra', name: 'Terra', fast: true, contextWindow: 272_000 }, { slug: 'gpt-6.2-sol', name: 'Sol' }] })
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
