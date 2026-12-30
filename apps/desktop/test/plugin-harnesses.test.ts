import assert from 'node:assert/strict'
import test from 'node:test'
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { describeModel } from '@cete/contracts/model-options.ts'
import { isProvider, resolveProviderInfo } from '@cete/contracts/providers.ts'
import { bundle } from '../src/extensions/packages.ts'
import { ExtensionRegistry } from '../src/extensions/registry.ts'
import { harnessProcessEnv, type ActiveHarness } from '../src/extensions/services.ts'
import { ModelClient } from '../src/runtime/providers.ts'

const mockAcpServerScript = `
const readline = require('node:readline');
const rl = readline.createInterface({ input: process.stdin });
const send = obj => process.stdout.write(JSON.stringify(obj) + '\\n');
let chosenModel = '';
rl.on('line', line => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.method === 'initialize') {
    send({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: 1, agentCapabilities: {} } });
  } else if (msg.method === 'session/new') {
    send({
      jsonrpc: '2.0',
      id: msg.id,
      result: {
        sessionId: 'sess-1',
        models: {
          availableModels: [
            { modelId: 'acme-pro-low', name: 'Acme Pro (Low)' },
            { modelId: 'acme-pro-high', name: 'Acme Pro (High)' },
            { modelId: 'acme-mini', name: 'Acme Mini' },
          ],
        },
      },
    });
  } else if (msg.method === 'session/set_model') {
    chosenModel = msg.params.modelId;
    send({ jsonrpc: '2.0', id: msg.id, result: {} });
  } else if (msg.method === 'session/set_mode') {
    send({ jsonrpc: '2.0', id: msg.id, result: {} });
  } else if (msg.method === 'session/prompt') {
    send({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'sess-1', update: { sessionUpdate: 'usage_update', used: 100, size: 512000 } } });
    send({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'sess-1', update: { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'checking env' } } } });
    send({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'sess-1', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'model=' + chosenModel + ' key=' + (process.env.ACME_TOKEN || '') } } } });
    send({ jsonrpc: '2.0', id: msg.id, result: { stopReason: 'end_turn', usage: { inputTokens: 80, outputTokens: 20 } } });
  }
});
`

test('bundle validates declarative harnesses and accepts harness-only plugin manifests', () => {
  const manifest = bundle({
    id: 'acme_acp',
    name: 'Acme ACP',
    version: '1.0.0',
    description: 'Connects the local Acme ACP engine.',
    services: [],
    harnesses: [
      { id: 'acme', name: 'Acme Engine', command: 'acme-cli', args: ['acp'], env: ['ACME_TOKEN'], description: 'Local ACP' },
    ],
    skills: [],
    agents: [],
  })
  assert.equal(manifest.harnesses?.length, 1)
  assert.equal(manifest.harnesses?.[0]?.id, 'acme')
  assert.deepEqual(manifest.harnesses?.[0]?.env, ['ACME_TOKEN'])

  assert.throws(() => bundle({
    id: 'bad', name: 'Bad', version: '1.0.0', services: [], skills: [], agents: [],
    harnesses: [{ id: 'BadId', name: 'Bad', command: 'acme', args: [] }],
  }))
})

test('ExtensionRegistry tests, saves, refreshes, streams, and deletes a plugin ACP harness end-to-end', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'cete-plugin-harness-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const serverFile = join(dir, 'mock-acp.cjs')
  writeFileSync(serverFile, mockAcpServerScript, 'utf8')

  let activeHarnesses: ActiveHarness[] = []
  const registry = new ExtensionRegistry(dir, {
    choose: async () => undefined,
    share: async () => {},
    seal: text => Buffer.from(text, 'utf8').toString('base64'),
    open: text => Buffer.from(text, 'base64').toString('utf8'),
    update: () => {},
    updateHarnesses: list => { activeHarnesses = list },
  })

  // 1. Test harness over real stdio ACP process
  const tested = await registry.manage({
    action: 'test-harness',
    draft: { id: 'acme', name: 'Acme Engine', command: process.execPath, args: [serverFile], env: ['ACME_TOKEN'] },
    values: { ACME_TOKEN: 'secret-token-value' },
  })
  assert.equal(tested.error, undefined)
  assert.ok(tested.ticket)
  assert.equal(tested.testedHarness?.models.length, 2)
  assert.equal(tested.testedHarness?.models[0]?.slug, 'acme-pro')
  assert.deepEqual(tested.testedHarness?.models[0]?.efforts, ['low', 'high'])

  // 2. Save & enable
  const saved = await registry.manage({ action: 'save-harness', ticket: tested.ticket! })
  assert.equal(saved.error, undefined)
  assert.equal(saved.harnesses?.length, 1)
  assert.equal(activeHarnesses.length, 1)
  assert.equal(activeHarnesses[0]?.secret.values?.ACME_TOKEN, 'secret-token-value')

  // 3. ModelClient + contracts integration with plugin:acme
  const settings = {
    provider: 'plugin:acme' as const,
    model: 'acme-pro',
    reasoningEffort: 'high' as const,
    maxToolSteps: 10,
    pluginHarnesses: registry.harnessStates(),
    enabledModels: { 'plugin:acme': ['acme-pro', 'acme-mini'] },
    providerModels: { 'plugin:acme': ['acme-pro', 'acme-mini'] },
  }
  assert.equal(isProvider('plugin:acme', [], settings.pluginHarnesses), true)
  assert.equal(resolveProviderInfo('plugin:acme', [], settings.pluginHarnesses)?.protocol, 'acp')
  assert.deepEqual(describeModel(settings, 'plugin:acme', 'acme-pro').levels, ['low', 'high'])

  let observedWindow: number | undefined
  const active = activeHarnesses[0]!
  const client = new ModelClient(
    () => settings,
    id => id === 'plugin:acme' ? 'connected' : '',
    undefined,
    {
      harnesses: {
        'plugin:acme': {
          id: 'plugin:acme',
          async resolve() {
            return { command: active.command, args: active.args, env: harnessProcessEnv(active.secret) }
          },
        },
      },
      onContextWindow: (provider, model, size) => {
        if (provider === 'plugin:acme') {
          observedWindow = size
          registry.recordHarnessContextWindow('acme', model, size)
        }
      },
    },
  )

  assert.equal(client.listProviders().some(p => p.id === 'plugin:acme' && p.name === 'Acme Engine'), true)
  assert.equal(client.listModels('plugin:acme').length, 2)

  let reply = ''
  let reasoning = ''
  for await (const chunk of client.stream({
    provider: 'plugin:acme',
    model: 'acme-pro',
    reasoningEffort: 'high',
    messages: [{ role: 'user', content: [{ type: 'text', text: 'hello' }] }],
  })) {
    if (chunk.type === 'text-delta') reply += chunk.text
    if (chunk.type === 'reasoning-delta') reasoning += chunk.text
  }
  assert.equal(reasoning, 'checking env')
  assert.equal(reply, 'model=acme-pro-high key=secret-token-value')
  assert.equal(observedWindow, 512_000)
  assert.equal(registry.harnessStates()[0]?.models[0]?.contextWindow, 512_000)

  // 4. Refresh preserves discovered context window
  const refreshed = await registry.manage({ action: 'refresh-harness', id: 'acme' })
  assert.equal(refreshed.error, undefined)
  assert.equal(refreshed.harnesses?.[0]?.models[0]?.contextWindow, 512_000)

  // 5. Disable & delete removes encrypted credential file
  const disabled = await registry.manage({ action: 'set-harness', id: 'acme', enabled: false })
  assert.equal(disabled.harnesses?.[0]?.enabled, false)
  assert.equal(activeHarnesses.length, 0)

  const deleted = await registry.manage({ action: 'delete-harness', id: 'acme' })
  assert.equal(deleted.harnesses?.length, 0)
  const bins = readdirSync(join(dir, 'plugins')).filter(f => f.endsWith('.bin'))
  assert.equal(bins.length, 0)
  assert.ok(existsSync(join(dir, 'plugins', 'catalog.json')))
})
