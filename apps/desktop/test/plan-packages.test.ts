import assert from 'node:assert/strict'
import test from 'node:test'
import { createHash } from 'node:crypto'
import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { testTempDir } from '../../../test/fixtures/cleanup.ts'
import { planFor, quotaPlan } from '@cete/contracts/plans.ts'
import { connectedPlans } from '@cete/contracts/plan-limits.ts'
import { isProvider, resolveProviderEndpoint, validKey } from '@cete/contracts/providers.ts'
import { discoverPackages } from '../src/plugins/index.ts'
import { PlanServices } from '../src/plugins/services.ts'

const host = {
  name: 'Test', development: false, open: async () => assert.fail('No external browser'),
  seal: () => assert.fail('No credentials'), decrypt: () => assert.fail('No credentials'),
}

// Simulate a separately deployed third provider. There is no provider import or switch in the host.
function deploy(root: string, id: string, corrupt = false) {
  const image = '<svg xmlns="http://www.w3.org/2000/svg"><circle pathLength="100" stroke-dasharray="{{percent}} 100"/></svg>'
  const manifest = {
    apiVersion: 1, id, name: 'Example', version: '1.2.3', quotaSource: id + '_usage', mode: 'local',
    link: 'https://example.invalid/', url: '', copy: {}, badge: { image, staticImage: image },
  }
  const code = [
    "const fs = require('node:fs')",
    "fs.writeFileSync(__filename + '.loaded', 'yes')",
    'exports.manifest = ' + JSON.stringify(manifest),
    'exports.harness = { id: exports.manifest.id, resolve: async () => undefined }',
    "exports.quota = { source: exports.manifest.quotaSource, read: async () => [{ group: 'a', name: 'day', remaining: 37 }] }",
    'exports.activate = () => {',
    '  let connected = false',
    '  return { status: () => ({ connected, models: [] }), refreshModels: async () => false,',
    "    manage: async ({kind}) => { connected = kind === 'connect'; return 'ok' } }",
    '}',
  ].join('\n')
  const sha256 = createHash('sha256').update(code).digest('hex')
  writeFileSync(join(root, id + '.json'), JSON.stringify({ manifest, sha256 }))
  writeFileSync(join(root, id + '.cjs'), code + (corrupt ? ' ' : ''))
  return join(root, id + '.cjs.loaded')
}

test('discovery is data only, installation is per profile, and a third plan supplies its own badge', async t => {
  const root = testTempDir(t, 'cete-plans-')
  const profile = testTempDir(t, 'cete-plan-state-')
  const loaded = deploy(root, 'example_plan')
  const corrupted = deploy(root, 'bad_package', true)
  deploy(profile, 'profile_package')
  discoverPackages(root)
  const services = new PlanServices(profile, host)
  const id = 'example_plan'
  assert.equal(planFor('profile_package'), undefined)
  assert.equal(existsSync(loaded), false)
  assert.deepEqual(services.states(), {})
  assert.throws(() => services.setInstalled('bad_package', true), /checksum/)
  assert.equal(existsSync(corrupted), false)
  assert.equal(await services.manage(id, { kind: 'connect' }), 'failed')
  assert.equal(services.limits('example_plan_usage'), undefined)
  services.setInstalled(id, true)
  assert.equal(existsSync(loaded), true)
  assert.equal(isProvider(id), true)
  assert.equal(validKey(id, 'unrelated-key'), false)
  assert.equal(resolveProviderEndpoint(id)?.protocol, 'acp')
  assert.equal(await services.manage(id, { kind: 'login' }), 'failed')
  assert.equal(await services.manage(id, { kind: 'connect' }), 'ok')
  const sources = connectedPlans(services.states(), true)
  assert.deepEqual(sources, ['example_plan_usage'])
  assert.match(quotaPlan(sources[0]!)!.badge!.image, /circle/)
  assert.equal((await services.limits(sources[0]))?.[0]?.remaining, 37)
  assert.throws(() => services.setInstalled(id, false), /Disconnect/)
  await services.manage(id, { kind: 'disconnect' })
  assert.ok(new PlanServices(profile, host).states()[id])
  services.setInstalled(id, false)
  assert.equal(services.limits(sources[0]), undefined)
  assert.deepEqual(new PlanServices(profile, host).states(), {})
})

test('a damaged installation record fails closed', t => {
  const profile = testTempDir(t, 'cete-plan-legacy-')
  writeFileSync(join(profile, 'plan-installations.json'), '{')
  const service = new PlanServices(profile, host)
  assert.deepEqual(service.states(), {})
  assert.throws(() => service.setInstalled('example_plan', true), /Unavailable/)
})
